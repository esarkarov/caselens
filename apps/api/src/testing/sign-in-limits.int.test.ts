import { randomUUID } from 'node:crypto';

import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import type { RateLimitSettings } from '../platform/config';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import { captureLogs } from './agent-support';
import {
  TEST_PASSWORD,
  createHarness,
  createTenant,
  harnessRateLimits,
  type Harness,
  type Tenant,
} from './integration';
import { silentEventFeed } from './unit-deps';

const SIGN_IN = '/api/v1/auth/sign-in/email';
const MINUTE = 60_000;

/** Headers that differ between any two responses. */
const PER_RESPONSE = new Set(['x-request-id', 'date', 'set-cookie']);

describe('sign-in limits', () => {
  let harness: Harness;
  let tenant: Tenant;
  let at = 1_000_000;
  const apps: FastifyInstance[] = [];

  const limitedApp = async (
    lowered: Partial<RateLimitSettings> = {},
    { logs, checked }: { logs?: ReturnType<typeof captureLogs>; checked?: string[] } = {},
  ) => {
    const app = buildApp({
      logger: createLogger({ log: { level: logs ? 'info' : 'silent' } }, logs?.stream),
      database: harness.database,
      auth: {
        port: harness.auth.port,
        csrf: harness.auth.csrf,
        handler: async (request) => {
          const body: unknown = await request.clone().json();
          if (typeof body === 'object' && body !== null && 'email' in body) {
            checked?.push(String(body.email));
          }
          return harness.auth.handler(request);
        },
      },
      appBaseUrl: harness.config.auth.appBaseUrl,
      runtime: harness.runtime,
      eventFeed: silentEventFeed,
      shutdownTimeoutMs: 5_000,
      rateLimiter: createRateLimiter({
        settings: harnessRateLimits({ signInFailuresPerEmailMinute: 5, ...lowered }),
        now: () => at,
      }),
    });
    apps.push(app);
    await app.ready();
    return app;
  };

  const attempt = (
    app: FastifyInstance,
    email: string,
    password: string,
    headers: Record<string, string> = {},
  ): Promise<LightMyRequestResponse> =>
    app.inject({
      method: 'POST',
      url: SIGN_IN,
      headers: {
        origin: harness.config.auth.appBaseUrl,
        'content-type': 'application/json',
        ...headers,
      },
      payload: { email, password },
    });

  const statuses = async (app: FastifyInstance, email: string, passwords: readonly string[]) => {
    const seen: number[] = [];
    for (const password of passwords) seen.push((await attempt(app, email, password)).statusCode);
    return seen;
  };

  const wrong = () => `wrong-${randomUUID()}`;
  const unknownEmail = () => `nobody-${randomUUID().slice(0, 8)}@it.example`;

  const comparable = (response: LightMyRequestResponse) => {
    const body: unknown = response.body === '' ? null : response.json();
    const withoutId =
      typeof body === 'object' && body !== null && 'error' in body
        ? JSON.stringify(body).replace(String(response.headers['x-request-id']), '<id>')
        : JSON.stringify(body);
    return {
      status: response.statusCode,
      body: withoutId,
      headers: Object.fromEntries(
        Object.entries(response.headers).filter(([name]) => !PER_RESPONSE.has(name)),
      ),
    };
  };

  beforeAll(async () => {
    harness = await createHarness();
    tenant = await createTenant(harness);
  });

  afterAll(async () => {
    for (const app of apps) await app.close();
    await harness.close();
  });

  it('counts failed attempts per email and refuses the sixth, even with the right password', async () => {
    const app = await limitedApp();
    const { email } = tenant.users.tier2;
    expect(await statuses(app, email, Array.from({ length: 5 }, wrong))).toEqual([
      401, 401, 401, 401, 401,
    ]);
    const refused = await attempt(app, email, TEST_PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe('60');
    expect(refused.json()).toMatchObject({ error: { code: 'too_many_requests' } });

    at += MINUTE;
    expect((await attempt(app, email, TEST_PASSWORD)).statusCode).toBe(200);
  });

  it('does not count a successful sign-in', async () => {
    const app = await limitedApp();
    const { email } = tenant.users.tier1;
    const passwords = [wrong(), wrong(), wrong(), wrong(), TEST_PASSWORD, TEST_PASSWORD, wrong()];
    expect(await statuses(app, email, passwords)).toEqual([401, 401, 401, 401, 200, 200, 401]);
    expect(await statuses(app, email, [wrong()])).toEqual([429]);
  });

  it('normalizes the email: case and surrounding spaces count against one key', async () => {
    const app = await limitedApp({ signInFailuresPerEmailMinute: 2 });
    const email = unknownEmail();
    await attempt(app, email, wrong());
    await attempt(app, email.toUpperCase(), wrong());
    expect((await attempt(app, ` ${email} `, wrong())).statusCode).toBe(429);
  });

  it('lets at most five of twenty parallel wrong attempts reach the password check', async () => {
    const checked: string[] = [];
    const app = await limitedApp({}, { checked });
    const { email } = tenant.users.manager;
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => attempt(app, email, wrong())),
    );
    const counts = answers.map((answer) => answer.statusCode);
    expect(counts.filter((status) => status === 401)).toHaveLength(5);
    expect(counts.filter((status) => status === 429)).toHaveLength(15);
    expect(checked.filter((seen) => seen === email)).toHaveLength(5);
  });

  it('ignores x-forwarded-for: a new address does not reset the count', async () => {
    const app = await limitedApp();
    const email = unknownEmail();
    for (let index = 0; index < 5; index += 1) {
      await attempt(app, email, wrong(), { 'x-forwarded-for': '203.0.113.10' });
    }
    const moved = await attempt(app, email, wrong(), { 'x-forwarded-for': '198.51.100.20' });
    expect(moved.statusCode).toBe(429);
    const none = await attempt(app, email, wrong());
    expect(none.statusCode).toBe(429);
  });

  it('answers an unknown email exactly like a known one, before and at the limit', async () => {
    const app = await limitedApp({ signInFailuresPerEmailMinute: 2 });
    const known = tenant.users.admin.email;
    const unknown = unknownEmail();
    for (let index = 0; index < 3; index += 1) {
      const forKnown = await attempt(app, known, wrong());
      const forUnknown = await attempt(app, unknown, wrong());
      expect(comparable(forUnknown)).toEqual(comparable(forKnown));
    }
  });

  it('caps all attempts together, successful ones included, and opens after the window', async () => {
    const app = await limitedApp({ signInAttemptsMinute: 3 });
    expect((await attempt(app, tenant.users.tier2.email, TEST_PASSWORD)).statusCode).toBe(200);
    expect((await attempt(app, unknownEmail(), wrong())).statusCode).toBe(401);
    expect((await attempt(app, unknownEmail(), wrong())).statusCode).toBe(401);
    const refused = await attempt(app, tenant.users.tier1.email, TEST_PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe('60');
    at += MINUTE;
    expect((await attempt(app, tenant.users.tier1.email, TEST_PASSWORD)).statusCode).toBe(200);
  });

  it('logs a refused sign-in without the email', async () => {
    const logs = captureLogs();
    const app = await limitedApp({ signInFailuresPerEmailMinute: 1 }, { logs });
    const email = unknownEmail();
    await attempt(app, email, wrong());
    const refused = await attempt(app, email, wrong());
    expect(refused.statusCode).toBe(429);
    const lines = logs.lines.filter((line) => line['msg'] === 'rate limit refused a request');
    expect(lines).toEqual([
      expect.objectContaining({
        route: `POST ${SIGN_IN}`,
        limit: 'signInFailuresPerEmailMinute',
        requestId: refused.headers['x-request-id'],
      }),
    ]);
    const written = JSON.stringify(logs.lines).toLowerCase();
    expect(written).not.toContain(email);
    expect(written).not.toContain(email.split('@')[0]);
  });
});
