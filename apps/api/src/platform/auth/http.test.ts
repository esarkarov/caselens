import Fastify, { type FastifyInstance, type HTTPMethods } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { defaultRateLimits } from '../../testing/unit-deps';
import { registerErrorHandling } from '../errors';
import { createRateLimiter } from '../rate-limit';
import { createCsrfTokens } from './csrf';
import { authRoutes } from './http';

const APP_BASE_URL = 'http://web.test';

describe('authRoutes', () => {
  let app: FastifyInstance;
  const routes: string[] = [];
  const forwarded: Request[] = [];

  const send = (method: HTTPMethods, url: string) =>
    app.inject({ method, url, headers: { 'content-type': 'application/json' }, payload: '{}' });

  beforeAll(async () => {
    app = Fastify();
    registerErrorHandling(app);
    app.addHook('onRoute', (route) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      routes.push(...methods.map((method) => `${method} ${route.url}`));
    });
    await app.register(authRoutes, {
      appBaseUrl: APP_BASE_URL,
      limiter: createRateLimiter({ settings: defaultRateLimits() }),
      auth: {
        handler: (request) => {
          forwarded.push(request);
          return Promise.resolve(Response.json({ ok: true }));
        },
        port: { resolveSession: () => Promise.resolve(null) },
        csrf: createCsrfTokens({
          secret: 'unit-test-auth-secret'.padEnd(32, '-'),
          appBaseUrl: APP_BASE_URL,
        }),
      },
      checkToken: () => null,
      recordSignIn: () => Promise.resolve(),
    });
    await app.ready();
  });

  beforeEach(() => {
    forwarded.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it('registers exactly the endpoints the product uses', () => {
    expect(routes.toSorted()).toEqual([
      'POST /api/v1/auth/sign-in/email',
      'POST /api/v1/auth/sign-out',
    ]);
  });

  it.each(['/api/v1/auth/sign-in/email', '/api/v1/auth/sign-out'])(
    'forwards POST %s to Better Auth at that path only',
    async (path) => {
      const response = await send('POST', `${path}?redirect=/api/v1/auth/organization/leave`);

      expect(response.statusCode).toBe(200);
      expect(forwarded.map((request) => [request.method, request.url])).toEqual([
        ['POST', `${APP_BASE_URL}${path}`],
      ]);
    },
  );

  it.each([
    ['GET', '/api/v1/auth/sign-in/email'],
    ['GET', '/api/v1/auth/get-session'],
    ['GET', '/api/v1/auth/organization/list-members'],
    ['POST', '/api/v1/auth/organization/update-member-role'],
    ['POST', '/api/v1/auth/organization/leave'],
    ['POST', '/api/v1/auth/sign-up/email'],
    ['POST', '/api/v1/auth/update-user'],
    ['POST', '/api/v1/auth/sign-out/'],
    ['POST', '/api/v1/auth/SIGN-OUT'],
    ['POST', '/api/v1/auth/sign-in/email/../../organization/leave'],
    ['POST', '/api/v1/auth/x/../organization/update-member-role'],
    ['POST', '/api/v1/auth/sign-in%2Femail'],
    ['POST', '/api/v1/auth'],
    ['PUT', '/api/v1/auth/sign-out'],
    ['DELETE', '/api/v1/auth/sign-out'],
  ] satisfies [HTTPMethods, string][])(
    'answers %s %s with the not-found envelope without calling Better Auth',
    async (method, url) => {
      const response = await send(method, url);

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
      expect(forwarded).toEqual([]);
    },
  );
});
