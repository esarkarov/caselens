import { createHash, randomUUID } from 'node:crypto';

import { and, auditLog, eq } from '@caselens/db';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import type { AgentRuntime } from '../runtime';
import { captureLogs, type LogCapture } from './agent-support';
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
const SIGNED_IN = 'auth.signed_in';
const USER_AGENT = 'planted-agent/7.7 (sign-in audit test)';
const CLIENT_ADDRESS = '203.0.113.77';

describe('sign-in audit (ADR 0014, D3)', () => {
  let harness: Harness;
  let tenant: Tenant;
  const apps: FastifyInstance[] = [];

  const appWith = async (logs: LogCapture, runtime: AgentRuntime = harness.runtime) => {
    const app = buildApp({
      logger: createLogger({ log: { level: 'info' } }, logs.stream),
      database: harness.database,
      auth: harness.auth,
      appBaseUrl: harness.config.auth.appBaseUrl,
      runtime,
      eventFeed: silentEventFeed,
      shutdownTimeoutMs: 5_000,
      rateLimiter: createRateLimiter({ settings: harnessRateLimits() }),
    });
    apps.push(app);
    await app.ready();
    return app;
  };

  const signIn = (
    app: FastifyInstance,
    email: string,
    password = TEST_PASSWORD,
  ): Promise<LightMyRequestResponse> =>
    app.inject({
      method: 'POST',
      url: SIGN_IN,
      remoteAddress: CLIENT_ADDRESS,
      headers: {
        origin: harness.config.auth.appBaseUrl,
        'content-type': 'application/json',
        'user-agent': USER_AGENT,
        'x-forwarded-for': CLIENT_ADDRESS,
      },
      payload: { email, password },
    });

  const rowsOf = (userId: string) =>
    harness.database.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.actorUserId, userId), eq(auditLog.type, SIGNED_IN)));

  /** `name=value` of each cookie the response sets. */
  const cookiePairs = (response: LightMyRequestResponse): string[] => {
    const header = response.headers['set-cookie'];
    const cookies = Array.isArray(header) ? header : header === undefined ? [] : [header];
    return cookies.map((cookie) => cookie.split(';')[0] ?? '');
  };

  const cookieValues = (response: LightMyRequestResponse): string[] =>
    cookiePairs(response).map((pair) => pair.slice(pair.indexOf('=') + 1));

  const linesWith = (logs: LogCapture, message: string, requestId: unknown) =>
    logs.lines.filter((line) => line['msg'] === message && line['requestId'] === requestId);

  /** A user who belongs to `count` organizations, signed up with the test password. */
  const userIn = async (count: number) => {
    const email = `orgs-${String(count)}-${randomUUID().slice(0, 8)}@it.example`;
    const userId = await harness.auth.admin.ensureUser({
      email,
      password: TEST_PASSWORD,
      name: `member of ${String(count)}`,
    });
    for (let made = 0; made < count; made += 1) {
      const other = await createTenant(harness);
      await harness.auth.admin.ensureMember({
        organizationId: other.organizationId,
        userId,
        role: 'tier2',
      });
    }
    return { email, userId };
  };

  beforeAll(async () => {
    harness = await createHarness();
    tenant = await createTenant(harness);
  });

  afterAll(async () => {
    for (const app of apps) await app.close();
    await harness.close();
  });

  it('writes one row with the user, the organization and the request, and nothing about the client', async () => {
    const logs = captureLogs();
    const app = await appWith(logs);
    const { id: userId, email } = tenant.users.tier1;

    const response = await signIn(app, email);

    expect(response.statusCode, response.body).toBe(200);
    const rows = await rowsOf(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: tenant.organizationId,
      actorUserId: userId,
      type: SIGNED_IN,
      subjectType: 'user',
      subjectId: userId,
      sessionId: null,
      requestId: response.headers['x-request-id'],
      details: {},
    });
    expect(rows[0]?.createdAt).toBeInstanceOf(Date);
    const stored = JSON.stringify(rows);
    for (const planted of [email, USER_AGENT, CLIENT_ADDRESS, ...cookieValues(response)]) {
      expect(planted.length).toBeGreaterThan(0);
      expect(stored).not.toContain(planted);
    }
  });

  it('writes a log line for a failed sign-in, without the email or its hash, and no row', async () => {
    const logs = captureLogs();
    const app = await appWith(logs);
    const { id: userId, email } = tenant.users.manager;

    const response = await signIn(app, email, `wrong-${randomUUID()}`);

    expect(response.statusCode).toBe(401);
    expect(await rowsOf(userId)).toEqual([]);
    const lines = linesWith(logs, 'sign-in failed', response.headers['x-request-id']);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ status: 401 });
    const logged = JSON.stringify(logs.lines);
    const hashes = ['md5', 'sha1', 'sha256', 'sha512'].flatMap((algorithm) =>
      ['hex', 'base64', 'base64url'].map((encoding) =>
        createHash(algorithm)
          .update(email)
          .digest(encoding as 'hex' | 'base64' | 'base64url'),
      ),
    );
    for (const planted of [email, email.toUpperCase(), ...hashes]) {
      expect(logged).not.toContain(planted);
    }
  });

  it('writes no row for a failed sign-in sent with a valid session', async () => {
    const app = await appWith(captureLogs());
    const { email, userId } = await userIn(1);
    const signedIn = await signIn(app, email);
    expect(signedIn.statusCode, signedIn.body).toBe(200);

    const failed = await app.inject({
      method: 'POST',
      url: SIGN_IN,
      headers: {
        origin: harness.config.auth.appBaseUrl,
        'content-type': 'application/json',
        cookie: cookiePairs(signedIn).join('; '),
      },
      payload: { email, password: `wrong-${randomUUID()}` },
    });

    expect(failed.statusCode).toBe(401);
    expect((await rowsOf(userId)).map((row) => row.requestId)).toEqual([
      signedIn.headers['x-request-id'],
    ]);
  });

  it.each([
    ['no organization', 0],
    ['two organizations', 2],
  ])('signs in a user with %s, as the session does, and writes no row', async (_case, count) => {
    const logs = captureLogs();
    const app = await appWith(logs);
    const { email, userId } = await userIn(count);

    const response = await signIn(app, email);

    expect(response.statusCode, response.body).toBe(200);
    expect(await rowsOf(userId)).toEqual([]);
    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: {
        cookie: cookiePairs(response).join('; '),
      },
    });
    expect(me.statusCode).toBe(401);
    expect(
      linesWith(
        logs,
        'sign-in audit skipped: the session has no organization',
        response.headers['x-request-id'],
      ),
    ).toHaveLength(1);
  });

  it('lets the sign-in succeed when the audit write fails, and logs the failure as an error', async () => {
    const logs = captureLogs();
    const failing: AgentRuntime = {
      ...harness.runtime,
      audit: {
        ...harness.runtime.audit,
        append: () => Promise.reject(new Error('planted audit failure for the sign-in test')),
      },
    };
    const app = await appWith(logs, failing);
    const { id: userId, email } = tenant.users.tier2;

    const response = await signIn(app, email);

    expect(response.statusCode, response.body).toBe(200);
    expect(cookieValues(response).length).toBeGreaterThan(0);
    expect(await rowsOf(userId)).toEqual([]);
    const lines = linesWith(logs, 'sign-in audit failed', response.headers['x-request-id']);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 50, errorName: 'Error' });
    expect(JSON.stringify(logs.lines)).not.toContain('planted audit failure');
  });
});
