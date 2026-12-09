import diagnostics from 'node:diagnostics_channel';

import { createFakeRunner } from '@caselens/agent';
import {
  ActionResponse,
  Case,
  CaseSessionResponse,
  DatasetRowsPage,
  HealthResponse,
  ListCasesResponse,
  ListPoliciesResponse,
  MeResponse,
  PolicyVersionDetail,
  ReadyResponse,
  RunResponse,
  SessionActionsResponse,
  SessionSnapshot,
  StartRunResponse,
} from '@caselens/contracts';
import { cases, eq } from '@caselens/db';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { API_PREFIX } from '../platform/http';
import { actionBody, offerSession, refundCard } from './action-support';
import { createAgentBed, waitFor, type AgentBed } from './agent-support';
import { question, serve, type Api } from './api-support';

interface Fixture {
  readonly bed: AgentBed;
  readonly happy: Api;
  readonly stalled: Api;
}

type Send = (fixture: Fixture) => Promise<LightMyRequestResponse>;

interface ShapeCase {
  readonly schema: z.ZodType;
  /** Paths the body must hold, so that the nested shapes are really compared. */
  readonly carries: readonly string[];
  /** One request for each success status the route sends. */
  readonly sends: Readonly<Record<number, Send>>;
}

const AUTH_MOUNT = `${API_PREFIX}/auth/`;
const EVENT_STREAM = `GET ${API_PREFIX}/sessions/:id/events`;

const read =
  (path: string): Send =>
  async ({ happy }) =>
    happy.get(`${API_PREFIX}${path}`, await happy.cookie('tier2'));

async function startRun({ bed }: Fixture, api: Api) {
  const { sessionId } = await bed.newCase('HG-1001');
  const handle = await api.runtime.runs.startRun(bed.principal('tier2'), {
    sessionId,
    ...question(),
    requestId: 'req-shapes',
  });
  return { sessionId, handle };
}

async function finishedRun(fixture: Fixture) {
  const { sessionId, handle } = await startRun(fixture, fixture.happy);
  await handle.done;
  return { sessionId, runId: handle.run.id };
}

async function postMessage({ bed, happy }: Fixture, times: 1 | 2) {
  const { sessionId } = await bed.newCase('HG-1001');
  const cookie = await happy.cookie('tier2');
  const url = `${API_PREFIX}/sessions/${sessionId}/messages`;
  const body = question();
  const first = await happy.post(url, cookie, body);
  await waitFor(async () => {
    const state = await happy.runtime.runs.readStreamState(bed.tenant.organizationId, sessionId);
    return state?.activeRunId === null;
  });
  return times === 1 ? first : happy.post(url, cookie, body);
}

/** A tier1 refund above its 50.00 limit needs approval (202); a small tier2 one runs (200). */
async function requestRefund({ bed, happy }: Fixture, role: 'tier1' | 'tier2') {
  const card = refundCard(role === 'tier1' ? 5_001 : 100);
  const { caseId, sessionId, rev } = await offerSession(bed, happy, 'HG-1002', { refund: card });
  await bed.harness.database.db
    .update(cases)
    .set({ assigneeUserId: bed.tenant.users.tier1.id })
    .where(eq(cases.id, caseId));
  const response = await happy.post(
    `${API_PREFIX}/sessions/${sessionId}/actions`,
    await happy.cookie(role),
    actionBody('refund', card, rev),
  );
  return { sessionId, response };
}

const CASES: Readonly<Record<string, ShapeCase>> = {
  [`GET ${API_PREFIX}/healthz`]: {
    schema: HealthResponse,
    carries: ['status'],
    sends: { 200: read('/healthz') },
  },
  [`GET ${API_PREFIX}/readyz`]: {
    schema: ReadyResponse,
    carries: ['status'],
    sends: { 200: read('/readyz') },
  },
  [`GET ${API_PREFIX}/me`]: {
    schema: MeResponse,
    carries: ['principal.userId', 'organization.id'],
    sends: { 200: read('/me') },
  },
  [`GET ${API_PREFIX}/cases`]: {
    schema: ListCasesResponse,
    carries: ['items.0.id'],
    sends: {
      200: async (fixture) => {
        await fixture.bed.newCase('HG-1001');
        return read('/cases')(fixture);
      },
    },
  },
  [`GET ${API_PREFIX}/cases/:caseId`]: {
    schema: Case,
    carries: ['id'],
    sends: {
      200: async (fixture) => {
        const { caseId } = await fixture.bed.newCase('HG-1001');
        return read(`/cases/${caseId}`)(fixture);
      },
    },
  },
  [`GET ${API_PREFIX}/policies`]: {
    schema: ListPoliciesResponse,
    carries: ['items.0.limits'],
    sends: { 200: read('/policies') },
  },
  [`GET ${API_PREFIX}/policies/:versionId`]: {
    schema: PolicyVersionDetail,
    carries: ['limits', 'clauses.0.id'],
    sends: {
      200: (fixture) => read(`/policies/${fixture.bed.policyVersionId}`)(fixture),
    },
  },
  [`GET ${API_PREFIX}/sessions/:id/datasets/:dsId`]: {
    schema: DatasetRowsPage,
    carries: ['items.0'],
    sends: {
      200: async (fixture) => {
        const { sessionId, runId } = await finishedRun(fixture);
        const [dataset] = (await fixture.bed.rowsOf(runId, sessionId)).datasets;
        return read(`/sessions/${sessionId}/datasets/${dataset?.id ?? ''}`)(fixture);
      },
    },
  },
  [`GET ${API_PREFIX}/sessions/:id/snapshot`]: {
    schema: SessionSnapshot,
    carries: ['session.id', 'surface.root', 'messages.0.id', 'run.id', 'activity.0.seq'],
    sends: {
      200: async (fixture) => {
        const { sessionId } = await finishedRun(fixture);
        return read(`/sessions/${sessionId}/snapshot`)(fixture);
      },
    },
  },
  [`POST ${API_PREFIX}/cases/:caseId/session`]: {
    schema: CaseSessionResponse,
    carries: ['session.id'],
    sends: {
      200: async ({ bed, happy }) => {
        const { caseId } = await bed.newCase('HG-1001');
        return happy.post(`${API_PREFIX}/cases/${caseId}/session`, await happy.cookie('tier2'));
      },
    },
  },
  [`POST ${API_PREFIX}/sessions/:id/messages`]: {
    schema: StartRunResponse,
    carries: ['run.id', 'messageId'],
    sends: {
      200: (fixture) => postMessage(fixture, 2),
      202: (fixture) => postMessage(fixture, 1),
    },
  },
  [`POST ${API_PREFIX}/sessions/:id/actions`]: {
    schema: ActionResponse,
    carries: ['action.id', 'action.requestedBy.name', 'action.args.orderId'],
    sends: {
      200: async (fixture) => (await requestRefund(fixture, 'tier2')).response,
      202: async (fixture) => (await requestRefund(fixture, 'tier1')).response,
    },
  },
  [`GET ${API_PREFIX}/sessions/:id/actions`]: {
    schema: SessionActionsResponse,
    carries: ['surfaceRev', 'offers.0.elementId', 'actions.0.requestedBy.userId'],
    sends: {
      200: async (fixture) => {
        const { sessionId } = await requestRefund(fixture, 'tier1');
        return read(`/sessions/${sessionId}/actions`)(fixture);
      },
    },
  },
  [`POST ${API_PREFIX}/runs/:id/cancel`]: {
    schema: RunResponse,
    carries: ['run.id'],
    sends: {
      200: async (fixture) => {
        const { stalled } = fixture;
        const { handle } = await startRun(fixture, stalled);
        return stalled.post(
          `${API_PREFIX}/runs/${handle.run.id}/cancel`,
          await stalled.cookie('tier2'),
        );
      },
    },
  },
  [`POST ${API_PREFIX}/runs/:id/retry`]: {
    schema: RunResponse,
    carries: ['run.id'],
    sends: {
      202: async (fixture) => {
        const { bed, happy } = fixture;
        const doomed = await serve(bed, createFakeRunner({ scenario: 'stall' }));
        const { handle } = await startRun(fixture, doomed);
        await doomed.close();
        return happy.post(`${API_PREFIX}/runs/${handle.run.id}/retry`, await happy.cookie('tier2'));
      },
    },
  },
};

/** Every method and URL registered while `build` runs, the automatic HEAD twins left out. */
async function recordingRoutes<T>(build: () => Promise<T>) {
  const seen: { method: string; url: string }[] = [];
  const onInitialization = (message: unknown) => {
    const { fastify } = message as { fastify: FastifyInstance };
    fastify.addHook('onRoute', ({ method, url }) => {
      for (const one of [method].flat()) seen.push({ method: one, url });
    });
  };
  diagnostics.subscribe('fastify.initialization', onInitialization);
  try {
    const built = await build();
    const routes = seen
      .filter(
        ({ method, url }) =>
          method !== 'HEAD' || !seen.some((other) => other.method === 'GET' && other.url === url),
      )
      .map(({ method, url }) => `${method} ${url}`);
    return { built, routes };
  } finally {
    diagnostics.unsubscribe('fastify.initialization', onInitialization);
  }
}

describe('response shapes of every route (D-03)', () => {
  let fixture: Fixture;
  let registered: string[];

  beforeAll(async () => {
    const bed = await createAgentBed();
    const { built: happy, routes } = await recordingRoutes(() => serve(bed, createFakeRunner()));
    const stalled = await serve(bed, createFakeRunner({ scenario: 'stall' }));
    fixture = { bed, happy, stalled };
    registered = routes;
  });

  afterAll(async () => {
    await fixture.happy.close();
    await fixture.stalled.close();
    await fixture.bed.close();
  });

  it('has a case for every route under the API prefix, auth and the event stream apart', () => {
    const covered = registered.filter((route) => {
      const url = route.slice(route.indexOf(' ') + 1);
      return url.startsWith(`${API_PREFIX}/`) && !url.startsWith(AUTH_MOUNT);
    });

    expect(covered).toContain(EVENT_STREAM);
    expect(covered.filter((route) => route !== EVENT_STREAM).sort()).toEqual(
      Object.keys(CASES).sort(),
    );
  });

  describe.each(Object.entries(CASES))('%s', (_route, { schema, carries, sends }) => {
    it.each(Object.entries(sends))('answers %s with exactly its contract', async (status, send) => {
      const response = await send(fixture);

      expect(response.statusCode, response.body).toBe(Number(status));
      const body = response.json<unknown>();
      for (const path of carries) expect(body).toHaveProperty(path);
      expect(body).toEqual(schema.parse(body));
    });
  });
});
