import type { Database } from '@caselens/db';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';

import { actionsRoutes } from './features/actions';
import { auditRoutes } from './features/audit';
import { casesRoutes } from './features/cases';
import { datasetsRoutes } from './features/datasets';
import {
  createEventStreamGateway,
  eventsRoutes,
  type EventFeed,
  type EventStreamGateway,
  type EventStreamOptions,
} from './features/events';
import { membersRoutes } from './features/organizations';
import { policyRoutes } from './features/policy';
import { runsRoutes } from './features/runs';
import { sessionsRoutes } from './features/sessions';
import { createSnapshotsService, snapshotsRoutes } from './features/snapshots';
import { usageRoutes } from './features/usage';
import {
  authRoutes,
  authenticate,
  createCsrfCheck,
  meRoutes,
  requireCsrfToken,
  type AuthModule,
} from './platform/auth';
import { registerErrorHandling } from './platform/errors';
import { API_PREFIX, SECURITY_HEADERS, healthRoutes, requireAllowedOrigin } from './platform/http';
import {
  REQUEST_ID_HEADER,
  RequestLogController,
  generateRequestId,
  logAbortedRequest,
  openLogScope,
  requestLoggerWithoutUrl,
  resumeLogScope,
} from './platform/logging';
import { limitPrincipalRequests, type RateLimiter } from './platform/rate-limit';
import type { AgentRuntime } from './runtime';

declare module 'fastify' {
  interface FastifyInstance {
    eventStreams: Pick<EventStreamGateway, 'stats'>;
  }
}

export interface AppDeps {
  logger: FastifyBaseLogger;
  database: { readonly db: Database; ping(): Promise<void> };
  auth: Pick<AuthModule, 'port' | 'handler' | 'csrf'>;
  appBaseUrl: string;
  runtime: AgentRuntime;
  /** Tells the streams that the event log has grown. */
  eventFeed: EventFeed;
  shutdownTimeoutMs: number;
  rateLimiter: RateLimiter;
  eventStream?: Partial<EventStreamOptions>;
}

const RUNS_SHUTDOWN_SHARE = 0.6;
const STREAMS_SHUTDOWN_SHARE = 0.2;

export function buildApp({
  logger,
  database,
  auth,
  appBaseUrl,
  runtime,
  eventFeed,
  shutdownTimeoutMs,
  rateLimiter,
  eventStream,
}: AppDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: generateRequestId,
    requestIdHeader: false,
    logController: new RequestLogController(),
    childLoggerFactory: requestLoggerWithoutUrl,
    return503OnClosing: true,
  });

  app.decorateRequest('principal', null);
  app.decorateRequest('authSession', null);
  app.decorateRequest('rateLimitReceipt', null);
  app.decorateRequest('logScope', null);
  const checkToken = createCsrfCheck(auth.csrf);
  app.addHook('onRequest', openLogScope);
  app.addHook('preValidation', resumeLogScope);
  app.addHook('onRequestAbort', logAbortedRequest);
  app.addHook('onRequest', (request, reply, done) => {
    void reply.header(REQUEST_ID_HEADER, request.id).headers(SECURITY_HEADERS);
    done();
  });
  app.addHook('onRequest', requireAllowedOrigin(appBaseUrl));

  const {
    cases,
    sessions,
    datasets,
    policy,
    runs,
    surfaces,
    events,
    actions,
    auditReader,
    usage,
    members,
  } = runtime;
  const snapshots = createSnapshotsService(database.db, { sessions, surfaces, runs, events });
  const gateway = createEventStreamGateway(
    {
      listAfter: (organizationId, sessionId, after, limit) =>
        events.listAfter(organizationId, sessionId, after, limit),
      readState: (organizationId, sessionId) => runs.readStreamState(organizationId, sessionId),
    },
    eventStream,
  );
  app.decorate('eventStreams', { stats: () => gateway.stats() });

  let feed: ReturnType<EventFeed['start']> | undefined;
  app.addHook('onReady', async () => {
    feed = eventFeed.start({
      onAppend: (notice) => {
        gateway.notify(notice.sessionId);
      },
      onReset: () => {
        gateway.wakeAll();
      },
    });
    await feed.ready;
  });
  let draining = false;
  // `close` only drops connections that are idle when it starts. A request still in flight then
  // must take its connection with it, or the keep-alive socket holds the shutdown open.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (draining) void reply.header('connection', 'close');
    done(null, payload);
  });
  // Runs before the server stops waiting for open connections: first end the runs, so their last
  // events can still be delivered, then end the streams (an open one would block `close`).
  app.addHook('preClose', async () => {
    draining = true;
    gateway.beginShutdown();
    await runs.shutdown(Math.floor(shutdownTimeoutMs * RUNS_SHUTDOWN_SHARE));
    await gateway.close(Math.floor(shutdownTimeoutMs * STREAMS_SHUTDOWN_SHARE));
  });
  app.addHook('onClose', async () => {
    await feed?.close();
  });

  registerErrorHandling(app);
  void app.register(healthRoutes, {
    prefix: API_PREFIX,
    checkDatabase: () => database.ping(),
    eventFeedDownMs: () => feed?.downMs() ?? 0,
  });
  void app.register(authRoutes, {
    auth,
    appBaseUrl,
    limiter: rateLimiter,
    checkToken,
    recordSignIn: ({ userId, organizationId, requestId }) =>
      runtime.audit
        .append(organizationId, {
          actorUserId: userId,
          type: 'auth.signed_in',
          subjectType: 'user',
          subjectId: userId,
          requestId,
        })
        .then(() => undefined),
  });
  void app.register(
    (scope, _options, done) => {
      scope.addHook('onRequest', authenticate(auth.port));
      scope.addHook('onRequest', requireCsrfToken(checkToken));
      scope.addHook('onRequest', limitPrincipalRequests(rateLimiter));
      void scope.register(meRoutes, { auth: auth.port, csrf: auth.csrf });
      void scope.register(casesRoutes, { cases });
      void scope.register(policyRoutes, { policy });
      void scope.register(datasetsRoutes, { datasets });
      void scope.register(sessionsRoutes, { sessions });
      void scope.register(runsRoutes, { runs, sessions, limiter: rateLimiter });
      void scope.register(snapshotsRoutes, { snapshots });
      void scope.register(actionsRoutes, { actions });
      void scope.register(eventsRoutes, { gateway, auth: auth.port, sessions, events });
      void scope.register(auditRoutes, { auditReader });
      void scope.register(usageRoutes, { usage });
      void scope.register(membersRoutes, { members });
      done();
    },
    { prefix: API_PREFIX },
  );

  return app;
}
