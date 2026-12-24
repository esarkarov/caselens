import { ErrorEnvelope } from '@caselens/contracts';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { registerErrorHandling, serviceUnavailable } from './index';

describe('error reasons', () => {
  let app: FastifyInstance;

  const errorOf = async (url: string) => {
    const response = await app.inject({ method: 'GET', url });
    return { status: response.statusCode, body: response.json<{ error: object }>() };
  };

  beforeAll(async () => {
    app = Fastify();
    registerErrorHandling(app);
    app.get('/priced', () => {
      throw serviceUnavailable('Runs cannot start.', 'prices_not_set');
    });
    app.get('/closing', () => {
      throw serviceUnavailable('The server is shutting down');
    });
    app.get('/broken', () => {
      throw new Error('boom');
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('sends the reason a refusal was given, with its code and message unchanged', async () => {
    const { status, body } = await errorOf('/priced');
    expect(status).toBe(503);
    expect(body.error).toMatchObject({
      code: 'service_unavailable',
      message: 'Runs cannot start.',
      reason: 'prices_not_set',
    });
    expect(ErrorEnvelope.parse(body).error.reason).toBe('prices_not_set');
  });

  it('sends no reason for any other refusal or failure', async () => {
    for (const url of ['/closing', '/broken', '/missing']) {
      const { body } = await errorOf(url);
      expect('reason' in body.error, url).toBe(false);
    }
  });
});
