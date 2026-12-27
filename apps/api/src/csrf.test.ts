import { ErrorEnvelope } from '@caselens/contracts';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from './app';
import { fakeAuthPort, unitCsrfTokens, unitTestDeps } from './testing/unit-deps';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ORIGIN = 'http://127.0.0.1:3000';
const REFUSAL = 'The request could not be verified. Reload the page and try again.';

/** Every mutating route; only sign-in, which has no session yet, keeps the `Origin` rule alone. */
const EXPECTED: Readonly<Record<string, 'token' | 'origin only'>> = {
  'POST /api/v1/auth/sign-in/email': 'origin only',
  'POST /api/v1/auth/sign-out': 'token',
  'POST /api/v1/sessions/:id/messages': 'token',
  'POST /api/v1/runs/:id/retry': 'token',
  'POST /api/v1/runs/:id/cancel': 'token',
  'POST /api/v1/sessions/:id/interactions': 'token',
  'POST /api/v1/sessions/:id/actions': 'token',
  'POST /api/v1/sessions/:id/actions/decline': 'token',
  'POST /api/v1/approvals/:approvalId/decision': 'token',
  'PATCH /api/v1/members/:id': 'token',
  'POST /api/v1/cases/:caseId/session': 'token',
};

const urlOf = (route: string) => route.replace(/:[A-Za-z]+/g, 'unit-test-param');

describe('CSRF token by route', () => {
  let app: FastifyInstance;
  let cookie = '';
  let token = '';
  const mutating: string[] = [];

  beforeAll(async () => {
    const principal = { userId: 'u1', organizationId: 'o1', role: 'manager' as const };
    app = buildApp(
      unitTestDeps({
        auth: {
          port: fakeAuthPort(principal),
          handler: () => Promise.resolve(new Response(null, { status: 204 })),
          csrf: unitCsrfTokens(),
        },
      }),
    );
    app.addHook('onRoute', (route) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) {
        if (MUTATING.has(method)) mutating.push(`${method} ${route.url}`);
      }
    });
    await app.ready();
    const me = await app.inject({ method: 'GET', url: '/api/v1/me' });
    const issued = String(me.headers['set-cookie']).split(';')[0] ?? '';
    cookie = issued;
    token = issued.slice(issued.indexOf('=') + 1);
  });

  afterAll(async () => {
    await app.close();
  });

  const send = (route: string, headers: Record<string, string>) => {
    const [method = 'POST', path = ''] = route.split(' ');
    return app.inject({
      method,
      url: urlOf(path),
      headers: { origin: ORIGIN, ...headers },
    });
  };

  it('lists every mutating route, so a new one cannot go unchecked', () => {
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/);
    expect(mutating.toSorted()).toEqual(Object.keys(EXPECTED).toSorted());
  });

  it.each(Object.entries(EXPECTED))('%s: %s', async (route, rule) => {
    const withoutToken = await send(route, { cookie });
    const withToken = await send(route, { cookie, 'x-csrf-token': token });
    expect(withToken.statusCode, route).not.toBe(403);
    if (rule === 'origin only') {
      expect(withoutToken.statusCode, route).not.toBe(403);
      return;
    }
    expect(withoutToken.statusCode, route).toBe(403);
    expect(ErrorEnvelope.parse(withoutToken.json()).error).toMatchObject({
      code: 'forbidden',
      message: REFUSAL,
    });
  });
});
