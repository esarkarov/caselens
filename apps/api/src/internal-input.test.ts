import type { Principal } from '@caselens/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { buildApp } from './app';
import { AppError } from './platform/errors';
import { unitTestDeps } from './testing/unit-deps';

const principal: Principal = { userId: 'user-1', organizationId: 'org-1', role: 'tier2' };

/** Roadmap M-3: a service's own bad input is a server error (`500`), never the client's `400`. */
describe('services that validate their own input', () => {
  const deps = unitTestDeps();
  const app = buildApp(deps);
  const { runtime } = deps;

  const calls: Record<string, () => Promise<unknown>> = {
    'audit.append': () =>
      runtime.audit.append(principal.organizationId, {
        actorUserId: principal.userId,
        type: '',
        subjectType: 'run',
        subjectId: 'run-1',
        requestId: 'request-1',
      }),
    'datasets.createDataset': () =>
      runtime.datasets.createDataset(principal.organizationId, {
        sessionId: '',
        toolName: 'getOrder',
        columns: [],
        rows: [],
      }),
    'runs.startRun': () =>
      runtime.runs.startRun(principal, {
        sessionId: 'session-1',
        content: '   ',
        clientMsgId: 'client-1',
        requestId: 'request-1',
      }),
  };

  beforeAll(async () => {
    for (const [name, call] of Object.entries(calls)) app.post(`/probe/${name}`, call);
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(Object.keys(calls))('%s throws a schema error, not an AppError', async (name) => {
    const error: unknown = await calls[name]?.().catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(ZodError);
    expect(error).not.toBeInstanceOf(AppError);
  });

  it.each(Object.keys(calls))('%s answers 500 with the generic envelope', async (name) => {
    const response = await app.inject({ method: 'POST', url: `/probe/${name}` });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: 'internal_error',
        message: 'Internal server error',
        requestId: response.headers['x-request-id'],
      },
    });
  });
});
