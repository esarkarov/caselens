import { createFakeRunner } from '@caselens/agent';
import { newId } from '@caselens/contracts';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createRateLimiter } from '../platform/rate-limit';
import { createAgentBed, waitFor, type AgentBed } from './agent-support';
import { question, serve, type Api } from './api-support';
import { TEST_PASSWORD, harnessRateLimits } from './integration';
import { openStream } from './sse-client';

const SIGN_IN = '/api/v1/auth/sign-in/email';

const hiddenSession = () => newId('session');

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};

describe('security headers on every API answer', () => {
  let bed: AgentBed;
  let api: Api;
  let origin: string;

  const signIn = (email: string, password: string) =>
    api.app.inject({
      method: 'POST',
      url: SIGN_IN,
      headers: {
        origin: bed.harness.config.auth.appBaseUrl,
        'content-type': 'application/json',
      },
      payload: { email, password },
    });

  beforeAll(async () => {
    bed = await createAgentBed();
    api = await serve(bed, createFakeRunner({ scenario: 'stall' }), {
      rateLimiter: createRateLimiter({
        settings: harnessRateLimits({ signInFailuresPerEmailMinute: 1 }),
      }),
    });
    origin = await api.listen();
  });

  afterAll(async () => {
    await api.close();
    await bed.close();
  });

  const answers: [string, number, () => Promise<LightMyRequestResponse>][] = [
    ['liveness', 200, () => api.get('/api/v1/healthz')],
    ['the signed-in member', 200, async () => api.get('/api/v1/me', await api.cookie('tier2'))],
    ['a sign-in', 200, () => signIn(bed.tenant.users.tier1.email, TEST_PASSWORD)],
    ['no session', 401, () => api.get('/api/v1/me')],
    [
      'a foreign origin',
      403,
      async () =>
        api.post(
          `/api/v1/sessions/${hiddenSession()}/messages`,
          await api.cookie('tier2'),
          question(),
          {
            origin: 'http://evil.example',
          },
        ),
    ],
    [
      'invalid input',
      400,
      async () => api.get('/api/v1/cases?limit=1000', await api.cookie('tier2')),
    ],
    ['an unknown route', 404, () => api.get('/api/v1/no-such-route')],
    [
      'a hidden session',
      404,
      async () =>
        api.get(`/api/v1/sessions/${hiddenSession()}/snapshot`, await api.cookie('tier2')),
    ],
    [
      'too many sign-in failures',
      429,
      async () => {
        const email = bed.tenant.users.manager.email;
        await signIn(email, 'not-the-password');
        return signIn(email, 'not-the-password');
      },
    ],
  ];

  it.each(answers)('%s (%i) is not stored and cannot be framed', async (_what, status, send) => {
    const response = await send();

    expect(response.statusCode).toBe(status);
    expect(response.headers).toMatchObject({ ...SECURITY, 'cache-control': 'no-store' });
  });

  it('the event stream carries them and keeps its own cache header', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    await api.runtime.runs.startRun(bed.principal('tier2'), {
      sessionId,
      ...question(),
      requestId: 'req-headers',
    });
    await waitFor(async () => (await bed.eventsOf(sessionId)).length >= 2);

    const stream = await openStream(`${origin}/api/v1/sessions/${sessionId}/events`, {
      cookie: await api.cookie('tier2'),
    });
    try {
      expect(stream.status).toBe(200);
      expect(Object.fromEntries(stream.headers)).toMatchObject({
        ...SECURITY,
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache, no-transform',
      });
    } finally {
      stream.close();
    }
  });
});
