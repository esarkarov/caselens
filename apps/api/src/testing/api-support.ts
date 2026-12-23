import { randomUUID } from 'node:crypto';

import type { AgentRunner } from '@caselens/agent';
import { SessionSnapshot, type Role, type ServerEventType } from '@caselens/contracts';
import { sql, type Transaction } from '@caselens/db';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';

import { buildApp, type AppDeps } from '../app';
import type { AppendServerEventInput } from '../features/events';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import type { AgentRuntime } from '../runtime';
import type { AgentBed, LogCapture, RuntimeOptions } from './agent-support';
import { browserHeaders, harnessRateLimits, signIn, type Tenant } from './integration';
import { silentEventFeed } from './unit-deps';

export interface Api {
  readonly app: FastifyInstance;
  readonly runtime: AgentRuntime;
  cookie(role: Role, tenant?: Tenant): Promise<string>;
  get(url: string, cookie?: string): Promise<LightMyRequestResponse>;
  /**
   * Sends the configured origin and the token read from the cookie, as the web client would,
   * unless `headers` names others.
   */
  post(
    url: string,
    cookie?: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<LightMyRequestResponse>;
  snapshot(sessionId: string, cookie: string): Promise<SessionSnapshot>;
  /** Binds an ephemeral port and returns the origin. */
  listen(): Promise<string>;
  close(): Promise<void>;
}

export interface ApiOptions extends Partial<Omit<AppDeps, 'logger' | 'runtime'>> {
  readonly logs?: LogCapture;
  readonly runtimeOptions?: RuntimeOptions;
}

export async function serve(
  bed: AgentBed,
  runner: AgentRunner,
  options: ApiOptions = {},
): Promise<Api> {
  const { logs, runtimeOptions = {}, ...overrides } = options;
  const runtime = bed.runtime(runner, runtimeOptions, logs);
  const app = buildApp({
    logger: createLogger({ log: { level: logs ? 'info' : 'silent' } }, logs?.stream),
    database: bed.harness.database,
    auth: bed.harness.auth,
    appBaseUrl: bed.harness.config.auth.appBaseUrl,
    eventFeed: silentEventFeed,
    shutdownTimeoutMs: 5_000,
    rateLimiter: createRateLimiter({ settings: harnessRateLimits() }),
    runtime,
    ...overrides,
  });
  await app.ready();
  const cookies = new Map<string, Promise<string>>();

  const api: Api = {
    app,
    runtime,
    cookie(role, tenant = bed.tenant) {
      const { email } = tenant.users[role];
      const cached = cookies.get(email) ?? signIn(bed.harness, email);
      cookies.set(email, cached);
      return cached;
    },
    get: (url, cookie) => app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} }),
    post: (url, cookie, body, headers = {}) =>
      app.inject({
        method: 'POST',
        url,
        headers: {
          origin: bed.harness.config.auth.appBaseUrl,
          ...browserHeaders(bed.harness, cookie),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
      }),
    async snapshot(sessionId, cookie) {
      const response = await api.get(`/api/v1/sessions/${sessionId}/snapshot`, cookie);
      if (response.statusCode !== 200) throw new Error(`snapshot: ${response.body}`);
      return SessionSnapshot.parse(response.json());
    },
    listen: () => app.listen({ host: '127.0.0.1', port: 0 }),
    close: () => app.close(),
  };
  return api;
}

export const question = (content = 'Why is this case open?') => ({
  content,
  clientMsgId: randomUUID(),
});

export const withoutRequestId = (response: LightMyRequestResponse) => {
  const body = response.json<{ error: { requestId?: string } }>();
  delete body.error.requestId;
  return { status: response.statusCode, ...body };
};

export interface Pause {
  /** Resolves with the backend pid of the held transaction. */
  readonly reached: Promise<number>;
  release(): void;
}

/** Holds the first transaction that appends `type`, with its locks, until `release()`. */
export function pauseAtEvent(runtime: AgentRuntime, type: ServerEventType): Pause {
  const reached = Promise.withResolvers<number>();
  const gate = Promise.withResolvers<undefined>();
  const original = runtime.events.appendServerEvent.bind(runtime.events);
  let used = false;
  runtime.events.appendServerEvent = async <T extends ServerEventType>(
    tx: Transaction,
    input: AppendServerEventInput<T>,
  ) => {
    if (!used && input.type === type) {
      used = true;
      const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      reached.resolve(rows[0]?.pid ?? 0);
      await gate.promise;
    }
    return original(tx, input);
  };
  return {
    reached: reached.promise,
    release: () => {
      gate.resolve(undefined);
    },
  };
}

export async function isBlocking(bed: AgentBed, pid: number): Promise<boolean> {
  const { rows } = await bed.harness.database.db.execute<{ blocked: boolean }>(
    sql`select exists (
      select 1 from pg_stat_activity where ${pid}::int = any(pg_blocking_pids(pid))
    ) as blocked`,
  );
  return rows[0]?.blocked === true;
}
