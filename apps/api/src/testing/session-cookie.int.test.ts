import { createFakeRunner } from '@caselens/agent';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import { createAuth } from '../platform/auth';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import { createAgentBed, type AgentBed } from './agent-support';
import { TEST_PASSWORD, harnessRateLimits } from './integration';
import { silentEventFeed } from './unit-deps';

/** B9: the attributes of Better Auth's session cookie, as the API sets it at sign-in. */
describe('session cookie attributes', () => {
  let bed: AgentBed;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    bed = await createAgentBed();
  });

  afterAll(async () => {
    await Promise.all(apps.map((app) => app.close()));
    await bed.close();
  });

  async function sessionCookieFrom(appBaseUrl: string): Promise<string[]> {
    const app = buildApp({
      logger: createLogger({ log: { level: 'silent' } }),
      database: bed.harness.database,
      auth: createAuth({
        db: bed.harness.database.db,
        secret: bed.harness.config.auth.secret,
        appBaseUrl,
      }),
      appBaseUrl,
      runtime: bed.runtime(createFakeRunner({ scenario: 'stall' })),
      eventFeed: silentEventFeed,
      shutdownTimeoutMs: 5_000,
      rateLimiter: createRateLimiter({ settings: harnessRateLimits() }),
    });
    apps.push(app);
    await app.ready();
    const signedIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in/email',
      headers: { origin: appBaseUrl, 'content-type': 'application/json' },
      payload: { email: bed.tenant.users.tier2.email, password: TEST_PASSWORD },
    });
    expect(signedIn.statusCode).toBe(200);
    return ([] as string[])
      .concat(signedIn.headers['set-cookie'] ?? [])
      .filter((cookie) => cookie.includes('session_token='));
  }

  const attributesOf = (cookie: string) =>
    cookie
      .split(';')
      .slice(1)
      .map((part) => part.trim().split('=')[0]?.toLowerCase() ?? '');

  it('is Secure, HttpOnly, SameSite=Lax, __Secure- prefixed and host-only with an https base', async () => {
    const cookies = await sessionCookieFrom('https://caselens.example');

    expect(cookies).toHaveLength(1);
    const [cookie = ''] = cookies;
    expect(cookie).toMatch(/^__Secure-better-auth\.session_token=[^;]+;/);
    expect(attributesOf(cookie)).toEqual(
      expect.arrayContaining(['secure', 'httponly', 'samesite', 'path']),
    );
    expect(cookie).toMatch(/; SameSite=Lax(;|$)/);
    expect(cookie).toMatch(/; Path=\/(;|$)/);
    expect(attributesOf(cookie)).not.toContain('domain');
  });

  it('is HttpOnly, SameSite=Lax, unprefixed, not Secure and host-only with the local http base', async () => {
    const cookies = await sessionCookieFrom('http://127.0.0.1:3000');

    expect(cookies).toHaveLength(1);
    const [cookie = ''] = cookies;
    expect(cookie).toMatch(/^better-auth\.session_token=[^;]+;/);
    expect(attributesOf(cookie)).toContain('httponly');
    expect(cookie).toMatch(/; SameSite=Lax(;|$)/);
    expect(attributesOf(cookie)).not.toContain('secure');
    expect(attributesOf(cookie)).not.toContain('domain');
  });
});
