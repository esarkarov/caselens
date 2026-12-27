import { ErrorEnvelope, MeResponse } from '@caselens/contracts';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from './app';
import { fakeAuthPort, unitCsrfTokens, unitTestDeps } from './testing/unit-deps';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('buildApp', () => {
  let app: FastifyInstance | undefined;

  const start = (...args: Parameters<typeof unitTestDeps>) => {
    app = buildApp(unitTestDeps(...args));
    return app;
  };

  afterEach(async () => {
    await app?.close();
  });

  it('serves the liveness endpoint without touching the database', async () => {
    const response = await start().inject({ method: 'GET', url: '/api/v1/healthz' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toMatch(UUID);
  });

  it('no longer serves the Phase 1 /health route', async () => {
    const response = await start().inject({ method: 'GET', url: '/api/v1/health' });

    expect(response.statusCode).toBe(404);
  });

  it('reports ready when the database check passes', async () => {
    const response = await start({
      database: { db: unitTestDeps().database.db, ping: () => Promise.resolve() },
    }).inject({ method: 'GET', url: '/api/v1/readyz' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ready' });
  });

  it('answers readyz with 503 and the envelope when the database is unreachable', async () => {
    const response = await start().inject({ method: 'GET', url: '/api/v1/readyz' });

    expect(response.statusCode).toBe(503);
    expect(ErrorEnvelope.parse(response.json())).toEqual({
      error: {
        code: 'service_unavailable',
        message: 'Database is not reachable',
        requestId: response.headers['x-request-id'],
      },
    });
  });

  it('rejects protected routes without a principal', async () => {
    const response = await start().inject({ method: 'GET', url: '/api/v1/me' });

    expect(response.statusCode).toBe(401);
    expect(response.json<ErrorEnvelope>().error.code).toBe('unauthenticated');
  });

  it('returns the principal and organization from /me', async () => {
    const principal = { userId: 'u1', organizationId: 'o1', role: 'tier2' as const };
    const response = await start({
      auth: {
        port: fakeAuthPort(principal),
        handler: () => Promise.resolve(new Response()),
        csrf: unitCsrfTokens(),
      },
    }).inject({ method: 'GET', url: '/api/v1/me' });

    expect(response.statusCode).toBe(200);
    expect(MeResponse.parse(response.json())).toEqual({
      principal,
      organization: { id: 'o1', name: 'Test Org', slug: 'test-org' },
    });
  });

  describe('the name on /me', () => {
    const nameFor = async (userName: string | null) => {
      const principal = { userId: 'u1', organizationId: 'o1', role: 'tier2' as const };
      const response = await start({
        auth: {
          port: fakeAuthPort(principal, userName),
          handler: () => Promise.resolve(new Response()),
          csrf: unitCsrfTokens(),
        },
      }).inject({ method: 'GET', url: '/api/v1/me' });
      expect(response.statusCode).toBe(200);
      return MeResponse.parse(response.json()).name;
    };

    it('is the name of the session, trimmed', async () => {
      expect(await nameFor(' Tess Tier ')).toBe('Tess Tier');
    });

    it.each([null, '', '   '])('is left out when there is none (%j)', async (userName) => {
      expect(await nameFor(userName)).toBeUndefined();
    });

    it('is cut to what the contract carries', async () => {
      expect(await nameFor('x'.repeat(5_000))).toBe(`${'x'.repeat(199)}…`);
    });
  });

  it('propagates a safe inbound request id', async () => {
    const response = await start().inject({
      method: 'GET',
      url: '/api/v1/healthz',
      headers: { 'x-request-id': 'trace-42' },
    });

    expect(response.headers['x-request-id']).toBe('trace-42');
  });

  it('answers unknown routes with the error envelope', async () => {
    const response = await start().inject({ method: 'GET', url: '/api/v1/nope' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: {
        code: 'not_found',
        message: 'Route GET /api/v1/nope not found',
        requestId: response.headers['x-request-id'],
      },
    });
  });

  it('hides internal error details behind the envelope', async () => {
    const instance = start();
    instance.get('/boom', () => {
      throw new Error('database password leaked in message');
    });

    const response = await instance.inject({ method: 'GET', url: '/boom' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: 'internal_error',
        message: 'Internal server error',
        requestId: response.headers['x-request-id'],
      },
    });
  });

  it('reports schema validation failures as client errors', async () => {
    const instance = start();
    instance.post(
      '/echo',
      {
        schema: {
          body: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
          },
        },
      },
      () => ({ ok: true }),
    );

    const response = await instance.inject({ method: 'POST', url: '/echo', payload: {} });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: {
        code: 'validation_failed',
        message: expect.any(String) as unknown,
        requestId: response.headers['x-request-id'],
        issues: [{ path: '', message: "must have required property 'name'" }],
      },
    });
  });

  it('reports malformed JSON as a bad request', async () => {
    const instance = start();
    instance.post('/echo', () => ({ ok: true }));

    const response = await instance.inject({
      method: 'POST',
      url: '/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{"broken"',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorEnvelope>().error.code).toBe('bad_request');
  });
});
