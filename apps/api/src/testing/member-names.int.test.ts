import { randomUUID } from 'node:crypto';

import { createFakeRunner } from '@caselens/agent';
import {
  ActionResponse,
  ListApprovalsResponse,
  ListAuditResponse,
  SessionActionsResponse,
  UsageResponse,
} from '@caselens/contracts';
import { cases, eq, user } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { API_PREFIX } from '../platform/http';
import { HARBOR, actionBody, orderLike, publishOffers, refundCard } from './action-support';
import { createAgentBed, type AgentBed } from './agent-support';
import { question, serve, type Api } from './api-support';
import { TEST_PASSWORD } from './integration';

const ORDER = 'ORD-LONGNAME-0';
const REQUESTER_NAME = 'Requester with a very long name '.repeat(10);
const APPROVER_NAME = 'Approver with a very long name '.repeat(10);
const cutTo200 = (name: string) => `${name.slice(0, 199)}…`;

const utcDay = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

describe('member names longer than a response carries', () => {
  let bed: AgentBed;
  let api: Api;
  let sessionId = '';
  let approvalId = '';

  beforeAll(async () => {
    bed = await createAgentBed();
    const businessData = {
      [bed.slug]: { ...HARBOR, orders: [...HARBOR.orders, orderLike(ORDER)] },
    };
    api = await serve(bed, createFakeRunner(), { runtimeOptions: { businessData } });
    const { db } = bed.harness.database;

    const card = refundCard(5_700, ORDER);
    const created = await bed.newCase('HG-1002');
    sessionId = created.sessionId;
    await db
      .update(cases)
      .set({ orderRef: ORDER, assigneeUserId: bed.tenant.users.tier1.id })
      .where(eq(cases.id, created.caseId));
    const rev = await publishOffers(api, bed.tenant.organizationId, sessionId, { refund: card });
    const requested = await api.post(
      `${API_PREFIX}/sessions/${sessionId}/actions`,
      await api.cookie('tier1'),
      actionBody('refund', card, rev),
    );
    approvalId = ActionResponse.parse(requested.json()).action.approval?.id ?? '';
    const approved = await api.post(
      `${API_PREFIX}/approvals/${approvalId}/decision`,
      await api.cookie('tier2'),
      { decision: 'approve', reason: 'Within policy' },
    );
    expect(approved.statusCode).toBe(200);

    const run = await api.runtime.runs.startRun(bed.principal('tier2'), {
      sessionId: (await bed.newCase('HG-1001')).sessionId,
      ...question(),
      requestId: 'req-long-names',
    });
    await run.done;

    await db
      .update(user)
      .set({ name: REQUESTER_NAME })
      .where(eq(user.id, bed.tenant.users.tier1.id));
    await db
      .update(user)
      .set({ name: APPROVER_NAME })
      .where(eq(user.id, bed.tenant.users.tier2.id));
  });

  afterAll(async () => {
    await api.close();
    await bed.close();
  });

  it('stores names longer than the bound for this test', () => {
    expect(REQUESTER_NAME.length).toBeGreaterThan(200);
    expect(APPROVER_NAME.length).toBeGreaterThan(200);
  });

  it('cuts them in usage, answering 200', async () => {
    const response = await api.get(
      `${API_PREFIX}/usage?from=${utcDay(-1)}&to=${utcDay(1)}`,
      await api.cookie('manager'),
    );

    expect(response.statusCode).toBe(200);
    const names = UsageResponse.parse(response.json()).rows.map((row) => row.name);
    expect(names).toContain(cutTo200(APPROVER_NAME));
  });

  it('cuts them in the organization audit, answering 200', async () => {
    const response = await api.get(
      `${API_PREFIX}/audit?sessionId=${sessionId}`,
      await api.cookie('manager'),
    );

    expect(response.statusCode).toBe(200);
    const names = ListAuditResponse.parse(response.json()).items.map((entry) => entry.actor?.name);
    expect(names).toContain(cutTo200(REQUESTER_NAME));
    expect(names).toContain(cutTo200(APPROVER_NAME));
  });

  it("cuts them in a case's audit, answering 200", async () => {
    const response = await api.get(
      `${API_PREFIX}/sessions/${sessionId}/audit`,
      await api.cookie('manager'),
    );

    expect(response.statusCode).toBe(200);
    const names = ListAuditResponse.parse(response.json()).items.map((entry) => entry.actor?.name);
    expect(names).toContain(cutTo200(REQUESTER_NAME));
    expect(names).toContain(cutTo200(APPROVER_NAME));
  });

  it("cuts them in the session's actions, answering 200", async () => {
    const response = await api.get(
      `${API_PREFIX}/sessions/${sessionId}/actions`,
      await api.cookie('manager'),
    );

    expect(response.statusCode).toBe(200);
    const [action] = SessionActionsResponse.parse(response.json()).actions;
    expect(action?.requestedBy.name).toBe(cutTo200(REQUESTER_NAME));
    expect(action?.approval?.decidedBy?.name).toBe(cutTo200(APPROVER_NAME));
  });

  it('cuts them in the approvals list, answering 200', async () => {
    const response = await api.get(
      `${API_PREFIX}/approvals?status=approved`,
      await api.cookie('manager'),
    );

    expect(response.statusCode).toBe(200);
    const item = ListApprovalsResponse.parse(response.json()).items.find(
      (entry) => entry.action.approval?.id === approvalId,
    );
    expect(item?.action.requestedBy.name).toBe(cutTo200(REQUESTER_NAME));
    expect(item?.action.approval?.decidedBy?.name).toBe(cutTo200(APPROVER_NAME));
  });

  it('refuses to create a member whose name is over the bound', async () => {
    const email = `long-${randomUUID().slice(0, 8)}@it.example`;

    await expect(
      bed.harness.auth.admin.ensureUser({ email, password: TEST_PASSWORD, name: 'n'.repeat(201) }),
    ).rejects.toThrow(/at most 200/);
    const stored = await bed.harness.database.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email));
    expect(stored).toEqual([]);
  });
});
