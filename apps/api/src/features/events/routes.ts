import {
  EventStreamQuery,
  LogQuery,
  LogResponse,
  SessionParams,
  type Principal,
} from '@caselens/contracts';
import type { FastifyPluginCallback, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { principalOf, type AuthPort } from '../../platform/auth';
import { AppError } from '../../platform/errors';
import { parseInput } from '../../platform/http';
import { logSensitiveRead } from '../../platform/logging';
import type { SessionsService } from '../sessions';
import type { EventStreamGateway, ResumePoint } from './gateway';
import type { EventsService } from './service';

const ResumeHeaders = z.object({ 'last-event-id': EventStreamQuery.shape.after });

/** `Last-Event-ID`, sent by the browser on its own reconnects, wins over `?after`. */
function resumePoint(request: FastifyRequest): ResumePoint {
  const headers = parseInput(
    ResumeHeaders,
    { 'last-event-id': request.headers['last-event-id'] },
    'headers',
  );
  const query = parseInput(EventStreamQuery, request.query, 'query');
  const lastEventId = headers['last-event-id'];
  if (lastEventId !== undefined) return { after: lastEventId, source: 'last-event-id' };
  if (query.after !== undefined) return { after: query.after, source: 'after' };
  return { after: 0, source: 'none' };
}

export interface EventsRoutesOptions {
  gateway: EventStreamGateway;
  auth: Pick<AuthPort, 'resolvePrincipal'>;
  sessions: Pick<SessionsService, 'getVisibleSession'>;
  events: Pick<EventsService, 'readLog'>;
}

export const eventsRoutes: FastifyPluginCallback<EventsRoutesOptions> = (
  app,
  { gateway, auth, sessions, events },
  done,
) => {
  const stillAllowed = async (
    request: FastifyRequest,
    opened: Principal,
    sessionId: string,
  ): Promise<boolean> => {
    const principal = await auth.resolvePrincipal(request);
    if (principal?.userId !== opened.userId || principal.organizationId !== opened.organizationId) {
      return false;
    }
    try {
      await sessions.getVisibleSession(principal, sessionId);
      return true;
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500) return false;
      throw error;
    }
  };

  app.get('/sessions/:id/log', { config: { rateLimit: 'reads' } }, async (request) => {
    const { id } = parseInput(SessionParams, request.params, 'params');
    const query = parseInput(LogQuery, request.query, 'query');
    const principal = principalOf(request);
    const page = LogResponse.parse(await events.readLog(principal, id, query));
    logSensitiveRead(request, principal);
    return page;
  });

  app.get(
    '/sessions/:id/events',
    { config: { rateLimit: 'streamOpens' } },
    async (request, reply) => {
      const { id } = parseInput(SessionParams, request.params, 'params');
      const resume = resumePoint(request);
      const principal = principalOf(request);
      await sessions.getVisibleSession(principal, id);
      await gateway.open({
        request,
        reply,
        principal,
        sessionId: id,
        resume,
        stillAllowed: () => stillAllowed(request, principal, id),
      });
      return reply;
    },
  );

  done();
};
