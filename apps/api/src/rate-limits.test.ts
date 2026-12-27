import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from './app';
import type { RouteRateLimit } from './platform/rate-limit';
import { unitTestDeps } from './testing/unit-deps';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Every mutating route, and the limited reads; an exempt route names its reason in the code. */
const EXPECTED: Readonly<Record<string, string>> = {
  'POST /api/v1/auth/sign-in/email': 'signIn',
  'POST /api/v1/auth/sign-out': 'exempt',
  'POST /api/v1/sessions/:id/messages': 'runStarts',
  'POST /api/v1/runs/:id/retry': 'runStarts',
  'POST /api/v1/runs/:id/cancel': 'exempt',
  'POST /api/v1/sessions/:id/interactions': 'interactions',
  'POST /api/v1/sessions/:id/actions': 'actionRequests',
  'POST /api/v1/sessions/:id/actions/decline': 'actionRequests',
  'POST /api/v1/approvals/:approvalId/decision': 'approvalDecisions',
  'PATCH /api/v1/members/:id': 'roleChanges',
  'POST /api/v1/cases/:caseId/session': 'exempt',
  'GET /api/v1/sessions/:id/events': 'streamOpens',
  'GET /api/v1/sessions/:id/log': 'reads',
  'GET /api/v1/sessions/:id/audit': 'reads',
  'GET /api/v1/audit': 'reads',
  'GET /api/v1/usage': 'reads',
};

describe('rate limits by route', () => {
  let app: FastifyInstance;
  const declared = new Map<string, RouteRateLimit | undefined>();

  beforeAll(async () => {
    app = buildApp(unitTestDeps());
    app.addHook('onRoute', (route) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) {
        if (method === 'HEAD') continue;
        declared.set(`${method} ${route.url}`, route.config?.rateLimit);
      }
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('gives every mutating route a limit or a recorded reason for having none', () => {
    const mutating = [...declared].filter(([route]) => MUTATING.has(route.split(' ')[0] ?? ''));
    expect(mutating.length).toBeGreaterThan(0);
    for (const [route, rateLimit] of mutating) {
      expect(rateLimit, route).toBeDefined();
      if (typeof rateLimit === 'object') expect(rateLimit.exempt.length, route).toBeGreaterThan(20);
    }
  });

  it('declares exactly the recorded table', () => {
    const limited = Object.fromEntries(
      [...declared].flatMap(([route, rateLimit]) =>
        rateLimit === undefined
          ? []
          : [[route, typeof rateLimit === 'string' ? rateLimit : 'exempt']],
      ),
    );
    expect(limited).toEqual(EXPECTED);
  });
});
