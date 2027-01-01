import { randomUUID } from 'node:crypto';

import { ErrorEnvelope, MeResponse } from '@caselens/contracts';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from './app';
import { EVENT_FEED_DOWN_LIMIT_MS } from './platform/http';
import { createLogger } from './platform/logging';
import { captureLogs, waitFor } from './testing/agent-support';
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

  describe('readiness and the event feed', () => {
    const withFeed = () => {
      const feed = { downMs: 0 };
      const logs = captureLogs();
      const instance = start({
        logger: createLogger({ log: { level: 'info' } }, logs.stream),
        database: { db: unitTestDeps().database.db, ping: () => Promise.resolve() },
        eventFeed: {
          start: () => ({
            ready: Promise.resolve(),
            downMs: () => feed.downMs,
            close: () => Promise.resolve(),
          }),
        },
      });
      const get = (path: string) => instance.inject({ method: 'GET', url: `/api/v1/${path}` });
      return { feed, logs, get };
    };

    it('stays ready up to the limit, is not ready past it, and recovers', async () => {
      const { feed, get } = withFeed();

      feed.downMs = EVENT_FEED_DOWN_LIMIT_MS;
      expect((await get('readyz')).statusCode).toBe(200);

      feed.downMs = EVENT_FEED_DOWN_LIMIT_MS + 1;
      const down = await get('readyz');
      expect(down.statusCode).toBe(503);
      expect(ErrorEnvelope.parse(down.json()).error).toEqual({
        code: 'service_unavailable',
        message: 'Event feed is not connected',
        requestId: down.headers['x-request-id'],
      });
      expect((await get('healthz')).statusCode).toBe(200);

      feed.downMs = 0;
      expect((await get('readyz')).statusCode).toBe(200);
    });

    it('logs a failed check with its reason, and a successful one not at info', async () => {
      const { feed, logs, get } = withFeed();

      await get('healthz');
      await get('readyz');
      expect(logs.lines).toEqual([]);

      feed.downMs = EVENT_FEED_DOWN_LIMIT_MS + 1;
      await get('readyz');
      await waitFor(() => logs.lines.length === 3);
      expect(logs.lines).toMatchObject([
        { msg: 'readiness check failed', check: 'event-feed', route: 'GET /api/v1/readyz' },
        { msg: 'request failed', route: 'GET /api/v1/readyz' },
        { msg: 'request completed', status: 503, route: 'GET /api/v1/readyz' },
      ]);
    });
  });

  it('names a route by its pattern and repeats no unknown path', async () => {
    const logs = captureLogs();
    const instance = start({ logger: createLogger({ log: { level: 'debug' } }, logs.stream) });
    const planted = randomUUID();

    await instance.inject({ method: 'GET', url: `/api/v1/cases/${planted}?q=${planted}` });
    await instance.inject({ method: 'GET', url: `/api/v1/${planted}` });
    await waitFor(() => logs.lines.filter((line) => line.msg === 'request completed').length === 2);

    const routes = new Set(logs.lines.map((line) => line.route));
    expect(routes).toEqual(new Set(['GET /api/v1/cases/:caseId', 'GET (no route)']));
    expect(logs.lines.every((line) => typeof line.requestId === 'string')).toBe(true);
    expect(JSON.stringify(logs.lines)).not.toContain(planted);
  });

  it('ends a request whose client left with one line of its own', async () => {
    const logs = captureLogs();
    const instance = start({ logger: createLogger({ log: { level: 'info' } }, logs.stream) });
    const entered = Promise.withResolvers<undefined>();
    const gate = Promise.withResolvers<undefined>();
    instance.get('/slow', async () => {
      entered.resolve(undefined);
      await gate.promise;
      return { done: true };
    });
    const origin = await instance.listen({ host: '127.0.0.1', port: 0 });
    const controller = new AbortController();
    const request = fetch(`${origin}/slow`, { signal: controller.signal });
    await entered.promise;

    controller.abort();
    await expect(request).rejects.toThrow();
    const ofRequest = () => logs.lines.filter((line) => line.route === 'GET /slow');
    await waitFor(() => ofRequest().length > 0);
    gate.resolve(undefined);

    expect(ofRequest()).toEqual([
      expect.objectContaining({
        msg: 'request aborted by the client',
        durationMs: expect.any(Number) as number,
      }),
    ]);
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
