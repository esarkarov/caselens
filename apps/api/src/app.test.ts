import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from './app';
import { createLogger } from './platform/logging';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('buildApp', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = buildApp({ logger: createLogger({ log: { level: 'silent' } }) });
  });

  afterEach(async () => {
    await app.close();
  });

  it('serves the liveness endpoint', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toMatch(UUID);
  });

  it('propagates a safe inbound request id', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { 'x-request-id': 'trace-42' },
    });

    expect(response.headers['x-request-id']).toBe('trace-42');
  });

  it('answers unknown routes with the error envelope', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/nope' });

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
    app.get('/boom', () => {
      throw new Error('database password leaked in message');
    });

    const response = await app.inject({ method: 'GET', url: '/boom' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: 'internal',
        message: 'Internal server error',
        requestId: response.headers['x-request-id'],
      },
    });
  });

  it('reports schema validation failures as client errors', async () => {
    app.post(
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

    const response = await app.inject({ method: 'POST', url: '/echo', payload: {} });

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
    app.post('/echo', () => ({ ok: true }));

    const response = await app.inject({
      method: 'POST',
      url: '/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{"broken"',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('bad_request');
  });
});
