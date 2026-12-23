import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Better Auth reads NODE_ENV once, when it loads, and turns its own limiter on in production.
vi.hoisted(() => {
  vi.stubEnv('NODE_ENV', 'production');
});

import { authSchema, createDatabase, type DatabaseHandle } from '@caselens/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import { integrationUrls } from '../../testing/integration';
import { AUTH_BASE_PATH, createAuth } from './better-auth';

vi.unstubAllEnvs();

const ATTEMPTS = 6;

describe("Better Auth's own limiter in production", () => {
  const { config, appUrl } = integrationUrls();
  const { appBaseUrl, secret } = config.auth;
  let database: DatabaseHandle;

  const signIn = (handler: (request: Request) => Promise<Response>) =>
    handler(
      new Request(new URL(`${AUTH_BASE_PATH}/sign-in/email`, appBaseUrl), {
        method: 'POST',
        headers: { origin: appBaseUrl, 'content-type': 'application/json' },
        body: JSON.stringify({
          email: `nobody-${randomUUID().slice(0, 8)}@it.example`,
          password: `wrong-${randomUUID()}`,
        }),
      }),
    );

  const statuses = async (handler: (request: Request) => Promise<Response>) => {
    const seen: number[] = [];
    for (let index = 0; index < ATTEMPTS; index += 1) seen.push((await signIn(handler)).status);
    return seen;
  };

  beforeAll(() => {
    database = createDatabase(appUrl, { maxConnections: 2 });
  });

  afterAll(async () => {
    await database.close();
  });

  it('is on by default in this process, so the setting under test is really production', async () => {
    const control = betterAuth({
      basePath: AUTH_BASE_PATH,
      baseURL: appBaseUrl,
      secret,
      trustedOrigins: [appBaseUrl],
      database: drizzleAdapter(database.db, { provider: 'pg', schema: authSchema }),
      emailAndPassword: { enabled: true },
      telemetry: { enabled: false },
    });
    expect(await statuses((request) => control.handler(request))).toContain(429);
  });

  it('is off in the CaseLens auth: every wrong attempt reaches the password check', async () => {
    const auth = createAuth({ db: database.db, secret, appBaseUrl });
    expect(await statuses((request) => auth.handler(request))).toEqual(
      Array.from({ length: ATTEMPTS }, () => 401),
    );
  });
});
