import type { Principal, UsageResponse, UsageRow } from '@caselens/contracts';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { registerErrorHandling } from '../../platform/errors';
import { usageRoutes } from './routes';
import type { UsageService } from './service';

const principal: Principal = {
  userId: globalThis.crypto.randomUUID(),
  organizationId: globalThis.crypto.randomUUID(),
  role: 'manager',
};

const row: UsageRow = {
  userId: principal.userId,
  name: 'Casey Manager',
  day: '2026-12-01',
  runs: 1,
  inputTokens: 10,
  outputTokens: 2,
  costMicros: 30,
};

const answer: UsageResponse = {
  rows: [row],
  totals: { runs: 1, inputTokens: 10, outputTokens: 2, costMicros: 30 },
};

describe('usageRoutes', () => {
  let app: FastifyInstance | undefined;

  const serve = async (read: UsageService['read']) => {
    app = Fastify();
    registerErrorHandling(app);
    app.decorateRequest('principal', null);
    app.addHook('onRequest', (request, _reply, done) => {
      request.principal = principal;
      done();
    });
    await app.register(usageRoutes, { usage: { read } });
    await app.ready();
    return app;
  };

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('answers what the service read, in the shape of the contract', async () => {
    const server = await serve(() => Promise.resolve(answer));
    const response = await server.inject({ url: '/usage?from=2026-12-01&to=2026-12-02' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(answer);
  });

  it('sends nothing the contract does not hold, even when the service returns more', async () => {
    const leaky = { ...answer, rows: [{ ...row, model: 'model-name-leak' }] };
    const server = await serve(() => Promise.resolve(leaky));
    const response = await server.inject({ url: '/usage?from=2026-12-01&to=2026-12-02' });

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('model-name-leak');
  });

  it('refuses a bad range before the service is asked', async () => {
    let asked = false;
    const server = await serve(() => {
      asked = true;
      return Promise.resolve(answer);
    });
    const response = await server.inject({ url: '/usage?from=2026-12-02&to=2026-12-01' });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
    expect(asked).toBe(false);
  });
});
