import { randomUUID } from 'node:crypto';

import { ErrorEnvelope, newId, type Role } from '@caselens/contracts';
import { and, auditLog, eq, messages, runs } from '@caselens/db';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import type { RateLimitSettings } from '../platform/config';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import { captureLogs, createAgentBed, waitFor, type AgentBed } from './agent-support';
import { question } from './api-support';
import {
  browserHeaders,
  createTenant,
  harnessRateLimits,
  signIn,
  type Tenant,
} from './integration';
import { silentEventFeed } from './unit-deps';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

interface RouteCase {
  readonly name: string;
  readonly lowered: keyof RateLimitSettings;
  readonly role: Role;
  readonly method: 'GET' | 'POST' | 'PATCH';
  readonly url: (sessionId: string) => string;
}

/** Each limited route, sent requests that pass the limiter and then fail fast or read nothing. */
const ROUTES: readonly RouteCase[] = [
  {
    name: 'messages',
    lowered: 'runStartsPerUserMinute',
    role: 'tier2',
    method: 'POST',
    url: (id) => `/api/v1/sessions/${id}/messages`,
  },
  {
    name: 'run retry',
    lowered: 'runStartsPerUserMinute',
    role: 'tier2',
    method: 'POST',
    url: () => `/api/v1/runs/${newId('run')}/retry`,
  },
  {
    name: 'interactions',
    lowered: 'interactionsPerUserMinute',
    role: 'tier2',
    method: 'POST',
    url: (id) => `/api/v1/sessions/${id}/interactions`,
  },
  {
    name: 'action requests',
    lowered: 'actionRequestsPerUserMinute',
    role: 'tier2',
    method: 'POST',
    url: (id) => `/api/v1/sessions/${id}/actions`,
  },
  {
    name: 'proposal rejections',
    lowered: 'actionRequestsPerUserMinute',
    role: 'tier2',
    method: 'POST',
    url: (id) => `/api/v1/sessions/${id}/actions/decline`,
  },
  {
    name: 'approval decisions',
    lowered: 'approvalDecisionsPerUserMinute',
    role: 'manager',
    method: 'POST',
    url: () => `/api/v1/approvals/${newId('approval')}/decision`,
  },
  {
    name: 'role changes',
    lowered: 'roleChangesPerUserMinute',
    role: 'tier2',
    method: 'PATCH',
    url: () => '/api/v1/members/not-a-member',
  },
  {
    name: 'stream opens',
    lowered: 'streamOpensPerUserMinute',
    role: 'tier2',
    method: 'GET',
    url: () => `/api/v1/sessions/${newId('session')}/events`,
  },
  {
    name: 'session log',
    lowered: 'readsPerUserMinute',
    role: 'tier2',
    method: 'GET',
    url: (id) => `/api/v1/sessions/${id}/log`,
  },
  {
    name: 'session audit',
    lowered: 'readsPerUserMinute',
    role: 'tier2',
    method: 'GET',
    url: (id) => `/api/v1/sessions/${id}/audit`,
  },
  {
    name: 'organization audit',
    lowered: 'readsPerUserMinute',
    role: 'manager',
    method: 'GET',
    url: () => '/api/v1/audit',
  },
  {
    name: 'usage',
    lowered: 'readsPerUserMinute',
    role: 'manager',
    method: 'GET',
    url: () => '/api/v1/usage',
  },
];

describe('rate limits on authenticated routes', () => {
  let bed: AgentBed;
  let foreign: Tenant;
  let at = 1_000_000;
  const apps: FastifyInstance[] = [];
  const cookies = new Map<string, Promise<string>>();

  const cookie = (role: Role, tenant: Tenant = bed.tenant) => {
    const { email } = tenant.users[role];
    const cached = cookies.get(email) ?? signIn(bed.harness, email);
    cookies.set(email, cached);
    return cached;
  };

  const limitedApp = async (
    lowered: Partial<RateLimitSettings>,
    logger = createLogger({ log: { level: 'silent' } }),
  ) => {
    const app = buildApp({
      logger,
      database: bed.harness.database,
      auth: bed.harness.auth,
      appBaseUrl: bed.harness.config.auth.appBaseUrl,
      runtime: bed.harness.runtime,
      eventFeed: silentEventFeed,
      shutdownTimeoutMs: 5_000,
      rateLimiter: createRateLimiter({ settings: harnessRateLimits(lowered), now: () => at }),
    });
    apps.push(app);
    await app.ready();
    return app;
  };

  const send = async (
    app: FastifyInstance,
    method: RouteCase['method'],
    url: string,
    role: Role,
    tenant?: Tenant,
    payload: unknown = {},
  ): Promise<LightMyRequestResponse> =>
    app.inject({
      method,
      url,
      headers: {
        origin: bed.harness.config.auth.appBaseUrl,
        ...browserHeaders(bed.harness, await cookie(role, tenant)),
      },
      ...(method === 'GET' ? {} : { payload: payload as Record<string, unknown> }),
    });

  const expectRefused = (response: LightMyRequestResponse, retryAfter: string) => {
    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBe(retryAfter);
    expect(ErrorEnvelope.parse(response.json()).error).toMatchObject({
      code: 'too_many_requests',
      requestId: response.headers['x-request-id'],
    });
  };

  beforeAll(async () => {
    bed = await createAgentBed();
    foreign = await createTenant(bed.harness);
  });

  afterAll(async () => {
    for (const app of apps) await app.close();
    await bed.close();
  });

  describe.each(ROUTES)('$name', ({ lowered, role, method, url }) => {
    it('lets the last allowed request pass, refuses the next, and opens after the window', async () => {
      const app = await limitedApp({ [lowered]: 2 });
      const { sessionId } = await bed.newCase('HG-1001');

      for (let sent = 0; sent < 2; sent += 1) {
        const allowed = await send(app, method, url(sessionId), role);
        expect(allowed.statusCode).not.toBe(429);
        expect(allowed.headers['retry-after']).toBeUndefined();
      }
      at += 15_000;
      expectRefused(await send(app, method, url(sessionId), role), '45');
      at += 45_000;
      expect((await send(app, method, url(sessionId), role)).statusCode).not.toBe(429);
    });
  });

  it('counts audit, log and usage reads in one bucket', async () => {
    const app = await limitedApp({ readsPerUserMinute: 2 });
    expect((await send(app, 'GET', '/api/v1/audit', 'manager')).statusCode).toBe(200);
    expect((await send(app, 'GET', '/api/v1/usage', 'manager')).statusCode).toBe(400);
    expectRefused(await send(app, 'GET', '/api/v1/audit', 'manager'), '60');
  });

  it('counts messages and run retries together', async () => {
    const app = await limitedApp({ runStartsPerUserMinute: 2 });
    const { sessionId } = await bed.newCase('HG-1001');
    await send(app, 'POST', `/api/v1/sessions/${sessionId}/messages`, 'tier2');
    await send(app, 'POST', `/api/v1/runs/${newId('run')}/retry`, 'tier2');
    expectRefused(await send(app, 'POST', `/api/v1/runs/${newId('run')}/retry`, 'tier2'), '60');
  });

  it('counts each user on their own: one at the limit leaves room for a colleague', async () => {
    const app = await limitedApp({ interactionsPerUserMinute: 1 });
    const { sessionId } = await bed.newCase('HG-1001');
    const url = `/api/v1/sessions/${sessionId}/interactions`;
    expect((await send(app, 'POST', url, 'tier2')).statusCode).toBe(400);
    expectRefused(await send(app, 'POST', url, 'tier2'), '60');
    expect((await send(app, 'POST', url, 'manager')).statusCode).toBe(400);
  });

  describe.each([
    {
      kind: 'messages and run starts',
      userHour: 'runStartsPerUserHour',
      organizationHour: 'runStartsPerOrganizationHour',
      url: (id: string) => `/api/v1/sessions/${id}/messages`,
    },
    {
      kind: 'action requests',
      userHour: 'actionRequestsPerUserHour',
      organizationHour: 'actionRequestsPerOrganizationHour',
      url: (id: string) => `/api/v1/sessions/${id}/actions`,
    },
  ] as const)('$kind per hour', ({ userHour, organizationHour, url }) => {
    it('stops one user at their hourly limit and leaves room in the organization for colleagues', async () => {
      const app = await limitedApp({ [userHour]: 3 });
      const { sessionId } = await bed.newCase('HG-1001');
      for (let sent = 0; sent < 3; sent += 1) {
        expect((await send(app, 'POST', url(sessionId), 'tier2')).statusCode).toBe(400);
        at += 5 * MINUTE;
      }
      expectRefused(await send(app, 'POST', url(sessionId), 'tier2'), String(HOUR / 1000 - 900));
      expect((await send(app, 'POST', url(sessionId), 'manager')).statusCode).toBe(400);
      at += HOUR;
      expect((await send(app, 'POST', url(sessionId), 'tier2')).statusCode).toBe(400);
    });

    it('stops the whole organization at its limit and never another organization', async () => {
      const app = await limitedApp({ [organizationHour]: 3 });
      const own = await bed.newCase('HG-1001');
      const other = await bed.newCase('HG-1001', foreign);
      expect((await send(app, 'POST', url(own.sessionId), 'tier2')).statusCode).toBe(400);
      expect((await send(app, 'POST', url(own.sessionId), 'manager')).statusCode).toBe(400);
      expect((await send(app, 'POST', url(own.sessionId), 'tier2')).statusCode).toBe(400);
      expectRefused(await send(app, 'POST', url(own.sessionId), 'manager'), '3600');
      expectRefused(await send(app, 'POST', url(own.sessionId), 'tier1'), '3600');
      for (const role of ['tier2', 'manager', 'tier2'] as const) {
        expect((await send(app, 'POST', url(other.sessionId), role, foreign)).statusCode).toBe(400);
      }
    });
  });

  describe('interactions and the run-start budgets', () => {
    const interactions = (id: string) => `/api/v1/sessions/${id}/interactions`;
    const messagesUrl = (id: string) => `/api/v1/sessions/${id}/messages`;

    it('counts an interaction against the per-user hourly run-start budget', async () => {
      const app = await limitedApp({ runStartsPerUserHour: 3 });
      const { sessionId } = await bed.newCase('HG-1001');
      expect((await send(app, 'POST', interactions(sessionId), 'tier2')).statusCode).toBe(400);
      expect((await send(app, 'POST', messagesUrl(sessionId), 'tier2')).statusCode).toBe(400);
      at += 10 * MINUTE;
      expect((await send(app, 'POST', interactions(sessionId), 'tier2')).statusCode).toBe(400);
      expectRefused(await send(app, 'POST', interactions(sessionId), 'tier2'), '3000');
      expectRefused(await send(app, 'POST', messagesUrl(sessionId), 'tier2'), '3000');
      expect((await send(app, 'POST', interactions(sessionId), 'manager')).statusCode).toBe(400);
    });

    it('counts an interaction against the organization hourly run-start budget', async () => {
      const app = await limitedApp({ runStartsPerOrganizationHour: 2 });
      const own = await bed.newCase('HG-1001');
      const other = await bed.newCase('HG-1001', foreign);
      expect((await send(app, 'POST', interactions(own.sessionId), 'tier2')).statusCode).toBe(400);
      expect((await send(app, 'POST', messagesUrl(own.sessionId), 'manager')).statusCode).toBe(400);
      expectRefused(await send(app, 'POST', interactions(own.sessionId), 'tier1'), '3600');
      expect(
        (await send(app, 'POST', interactions(other.sessionId), 'tier2', foreign)).statusCode,
      ).toBe(400);
    });

    it('refuses an interaction over the budget before reading its body', async () => {
      const app = await limitedApp({ runStartsPerUserHour: 1 });
      const { sessionId } = await bed.newCase('HG-1001');
      expect((await send(app, 'POST', messagesUrl(sessionId), 'tier2')).statusCode).toBe(400);
      const unreadable = await app.inject({
        method: 'POST',
        url: interactions(sessionId),
        headers: {
          origin: bed.harness.config.auth.appBaseUrl,
          ...browserHeaders(bed.harness, await cookie('tier2')),
          'content-type': 'application/json',
        },
        payload: '{"not json',
      });
      expectRefused(unreadable, '3600');
    });
  });

  it('refuses before any work: no message, no run and no event', async () => {
    const app = await limitedApp({ runStartsPerUserMinute: 1 });
    const first = await bed.newCase('HG-1001');
    const second = await bed.newCase('HG-1001');
    const messagesUrl = (id: string) => `/api/v1/sessions/${id}/messages`;

    const started = await send(
      app,
      'POST',
      messagesUrl(first.sessionId),
      'tier2',
      undefined,
      question(),
    );
    expect(started.statusCode).toBe(202);
    const refused = await send(
      app,
      'POST',
      messagesUrl(second.sessionId),
      'tier2',
      undefined,
      question(),
    );
    expectRefused(refused, '60');

    const { db } = bed.harness.database;
    expect(await db.select().from(runs).where(eq(runs.sessionId, second.sessionId))).toEqual([]);
    expect(
      await db.select().from(messages).where(eq(messages.sessionId, second.sessionId)),
    ).toEqual([]);
    expect(await bed.eventsOf(second.sessionId)).toEqual([]);
    await waitFor(async () => {
      const state = await bed.harness.runtime.runs.readStreamState(
        bed.tenant.organizationId,
        first.sessionId,
      );
      return state?.activeRunId === null;
    });
  });

  it('limits refused role changes before they are audited, so one over the limit writes nothing', async () => {
    const tenant = await createTenant(bed.harness);
    const app = await limitedApp({ roleChangesPerUserMinute: 1 });
    const url = `/api/v1/members/${randomUUID()}`;
    const refusals = () =>
      bed.harness.database.db
        .select({ id: auditLog.id })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.organizationId, tenant.organizationId),
            eq(auditLog.type, 'member.role_change_refused'),
          ),
        );

    expect((await send(app, 'PATCH', url, 'tier2', tenant, { role: 'manager' })).statusCode).toBe(
      403,
    );
    expectRefused(await send(app, 'PATCH', url, 'tier2', tenant, { role: 'manager' }), '60');
    expect(await refusals()).toHaveLength(1);
  });

  it('logs a refusal with the route, limit, request, user and organization', async () => {
    const logs = captureLogs();
    const app = await limitedApp(
      { roleChangesPerUserMinute: 1 },
      createLogger({ log: { level: 'info' } }, logs.stream),
    );
    await send(app, 'PATCH', '/api/v1/members/not-a-member', 'admin');
    const refused = await send(app, 'PATCH', '/api/v1/members/not-a-member', 'admin');
    expect(refused.statusCode).toBe(429);
    const lines = logs.lines.filter((line) => line['msg'] === 'rate limit refused a request');
    expect(lines).toEqual([
      expect.objectContaining({
        route: 'PATCH /api/v1/members/:id',
        limit: 'roleChangesPerUserMinute',
        requestId: refused.headers['x-request-id'],
        userId: bed.tenant.users.admin.id,
        organizationId: bed.tenant.organizationId,
      }),
    ]);
    expect(JSON.stringify(logs.lines)).not.toContain(bed.tenant.users.admin.email);
  });
});
