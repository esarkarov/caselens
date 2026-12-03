import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { registerErrorHandling } from '../errors';
import { requireAllowedOrigin } from './index';

const ALLOWED = 'http://web.test';
const MUTATING = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;
const SAFE = ['GET', 'HEAD', 'OPTIONS'] as const;

describe('requireAllowedOrigin', () => {
  let app: FastifyInstance;

  const statusOf = async (method: (typeof MUTATING | typeof SAFE)[number], origin?: string) => {
    const response = await app.inject({
      method,
      url: '/api/thing',
      ...(origin === undefined ? {} : { headers: { origin } }),
    });
    return response.statusCode;
  };

  beforeAll(async () => {
    app = Fastify();
    registerErrorHandling(app);
    app.addHook('onRequest', requireAllowedOrigin(ALLOWED));
    app.route({ method: [...MUTATING, 'GET', 'OPTIONS'], url: '/api/thing', handler: () => ({}) });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(MUTATING)('lets %s through only with the allowed origin', async (method) => {
    expect(await statusOf(method)).toBe(403);
    expect(await statusOf(method, 'http://evil.example')).toBe(403);
    expect(await statusOf(method, ALLOWED)).toBe(200);
  });

  it.each(SAFE)('leaves %s alone', async (method) => {
    expect(await statusOf(method)).toBe(200);
    expect(await statusOf(method, 'http://evil.example')).toBe(200);
  });
});
