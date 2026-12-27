import diagnostics from 'node:diagnostics_channel';

import { createFakeRunner } from '@caselens/agent';
import {
  ActionResponse,
  Case,
  CaseSessionResponse,
  DatasetRowsPage,
  HealthResponse,
  ListApprovalsResponse,
  ListAuditResponse,
  ListCasesResponse,
  ListMembersResponse,
  ListPoliciesResponse,
  LogResponse,
  MeResponse,
  MemberResponse,
  PolicyVersionDetail,
  ReadyResponse,
  RunResponse,
  SessionActionsResponse,
  SessionSnapshot,
  StartRunResponse,
  UsageResponse,
} from '@caselens/contracts';
import { cases, eq } from '@caselens/db';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { API_PREFIX } from '../platform/http';
import {
  HARBOR,
  actionBody,
  formCard,
  interactionBody,
  offerSession,
  orderLike,
  publishOffers,
  refundCard,
} from './action-support';
import { createAgentBed, waitFor, type AgentBed } from './agent-support';
import { question, serve, type Api } from './api-support';
import { TEST_PASSWORD, browserHeaders } from './integration';

interface Fixture {
  readonly bed: AgentBed;
  readonly happy: Api;
  readonly stalled: Api;
  /** Its executor never knows the outcome, so an approved action stays `executing` (202). */
  readonly uncertain: Api;
}

const SHAPE_ORDERS = Array.from({ length: 6 }, (_v, index) => `ORD-SHAPE-${String(index)}`);
let shapeOrders = 0;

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

async function postInteraction({ bed, happy }: Fixture, times: 1 | 2) {
  const { sessionId } = await bed.newCase('HG-1001');
  const rev = await publishOffers(happy, bed.tenant.organizationId, sessionId, {
    form: formCard(),
  });
  const cookie = await happy.cookie('tier2');
  const url = `${API_PREFIX}/sessions/${sessionId}/interactions`;
  const body = interactionBody('form', 'submit', { note: 'Left at the door' }, rev);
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

/** A tier1 refund of a whole order of its own (57.00) waits for a tier2 approval. */
async function pendingApproval({ bed }: Fixture, api: Api): Promise<string> {
  const orderRef = SHAPE_ORDERS[shapeOrders];
  shapeOrders += 1;
  if (!orderRef) throw new Error('No shape order left');
  const card = refundCard(5_700, orderRef);
  const { caseId, sessionId } = await bed.newCase('HG-1002');
  await bed.harness.database.db
    .update(cases)
    .set({ orderRef, assigneeUserId: bed.tenant.users.tier1.id })
    .where(eq(cases.id, caseId));
  const rev = await publishOffers(api, bed.tenant.organizationId, sessionId, { refund: card });
  const response = await api.post(
    `${API_PREFIX}/sessions/${sessionId}/actions`,
    await api.cookie('tier1'),
    actionBody('refund', card, rev),
  );
  const approvalId = ActionResponse.parse(response.json()).action.approval?.id;
  if (!approvalId) throw new Error(`No approval: ${response.body}`);
  return approvalId;
}

async function approve(fixture: Fixture, api: Api) {
  const approvalId = await pendingApproval(fixture, api);
  return api.post(`${API_PREFIX}/approvals/${approvalId}/decision`, await api.cookie('tier2'), {
    decision: 'approve',
    reason: 'Within policy',
  });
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
  [`POST ${API_PREFIX}/sessions/:id/interactions`]: {
    schema: StartRunResponse,
    carries: ['run.id', 'messageId'],
    sends: {
      200: (fixture) => postInteraction(fixture, 2),
      202: (fixture) => postInteraction(fixture, 1),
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
  [`POST ${API_PREFIX}/sessions/:id/actions/decline`]: {
    schema: ActionResponse,
    carries: ['action.id', 'action.requestedBy.name', 'action.decisionReason'],
    sends: {
      200: async ({ bed, happy }) => {
        const { sessionId, rev } = await offerSession(bed, happy, 'HG-1002', {
          refund: refundCard(100),
        });
        return happy.post(
          `${API_PREFIX}/sessions/${sessionId}/actions/decline`,
          await happy.cookie('tier2'),
          interactionBody(
            'refund',
            'reject',
            { actionId: 'issueRefund', reason: 'Not covered' },
            rev,
          ),
        );
      },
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
  [`GET ${API_PREFIX}/sessions/:id/log`]: {
    schema: LogResponse,
    carries: ['entries.0.seq', 'entries.0.event.payload', 'entries.0.createdAt', 'nextAfter'],
    sends: {
      200: async (fixture) => {
        const { sessionId } = await finishedRun(fixture);
        return read(`/sessions/${sessionId}/log`)(fixture);
      },
    },
  },
  [`GET ${API_PREFIX}/sessions/:id/audit`]: {
    schema: ListAuditResponse,
    carries: ['items.0.actor.name', 'items.0.details.status', 'nextCursor'],
    sends: {
      200: async (fixture) => {
        const { sessionId } = await finishedRun(fixture);
        return read(`/sessions/${sessionId}/audit`)(fixture);
      },
    },
  },
  [`GET ${API_PREFIX}/audit`]: {
    schema: ListAuditResponse,
    carries: ['items.0.actor.name', 'items.0.caseId', 'items.0.details', 'nextCursor'],
    sends: {
      200: async (fixture) => {
        await finishedRun(fixture);
        return fixture.happy.get(`${API_PREFIX}/audit`, await fixture.happy.cookie('manager'));
      },
    },
  },
  [`GET ${API_PREFIX}/usage`]: {
    schema: UsageResponse,
    carries: ['rows.0.userId', 'rows.0.name', 'rows.0.day', 'rows.0.costMicros', 'totals.runs'],
    sends: {
      200: async (fixture) => {
        await finishedRun(fixture);
        const today = new Date();
        const day = (offset: number) =>
          new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
        return fixture.happy.get(
          `${API_PREFIX}/usage?from=${day(-1)}&to=${day(1)}`,
          await fixture.happy.cookie('manager'),
        );
      },
    },
  },
  [`GET ${API_PREFIX}/members`]: {
    schema: ListMembersResponse,
    carries: ['members.0.id', 'members.0.userId', 'members.0.name', 'members.0.email'],
    sends: {
      200: async ({ happy }) => happy.get(`${API_PREFIX}/members`, await happy.cookie('admin')),
    },
  },
  [`PATCH ${API_PREFIX}/members/:id`]: {
    schema: MemberResponse,
    carries: ['member.id', 'member.userId', 'member.name', 'member.email', 'member.role'],
    sends: {
      200: async ({ bed, happy }) => {
        const { auth, config } = bed.harness;
        const userId = await auth.admin.ensureUser({
          email: `shape-${globalThis.crypto.randomUUID().slice(0, 8)}@it.example`,
          password: TEST_PASSWORD,
          name: 'Shape Member',
        });
        await auth.admin.ensureMember({
          organizationId: bed.tenant.organizationId,
          userId,
          role: 'tier1',
        });
        const listed = await happy.get(`${API_PREFIX}/members`, await happy.cookie('admin'));
        const memberId = ListMembersResponse.parse(listed.json()).members.find(
          (member) => member.userId === userId,
        )?.id;
        return happy.app.inject({
          method: 'PATCH',
          url: `${API_PREFIX}/members/${memberId ?? 'missing'}`,
          headers: {
            ...browserHeaders(bed.harness, await happy.cookie('admin')),
            origin: config.auth.appBaseUrl,
          },
          payload: { role: 'tier2' },
        });
      },
    },
  },
  [`GET ${API_PREFIX}/approvals`]: {
    schema: ListApprovalsResponse,
    carries: ['items.0.caseRef', 'items.0.action.approval.expiresAt', 'nextCursor'],
    sends: {
      200: async (fixture) => {
        await pendingApproval(fixture, fixture.happy);
        return read('/approvals')(fixture);
      },
    },
  },
  [`POST ${API_PREFIX}/approvals/:approvalId/decision`]: {
    schema: ActionResponse,
    carries: ['action.approval.decidedBy.name', 'action.approval.reason', 'action.args.orderId'],
    sends: {
      200: (fixture) => approve(fixture, fixture.happy),
      202: (fixture) => approve(fixture, fixture.uncertain),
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
    const businessData = {
      [bed.slug]: {
        ...HARBOR,
        orders: [...HARBOR.orders, ...SHAPE_ORDERS.map((ref) => orderLike(ref))],
      },
    };
    const { built: happy, routes } = await recordingRoutes(() =>
      serve(bed, createFakeRunner(), { runtimeOptions: { businessData } }),
    );
    const stalled = await serve(bed, createFakeRunner({ scenario: 'stall' }));
    const uncertain = await serve(bed, createFakeRunner(), {
      runtimeOptions: {
        businessData,
        actionExecutor: { execute: () => Promise.resolve({ outcome: 'unknown' }) },
      },
    });
    fixture = { bed, happy, stalled, uncertain };
    registered = routes;
  });

  afterAll(async () => {
    await fixture.happy.close();
    await fixture.stalled.close();
    await fixture.uncertain.close();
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
