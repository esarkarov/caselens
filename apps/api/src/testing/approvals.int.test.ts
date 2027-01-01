import { createFakeRunner } from '@caselens/agent';
import {
  ActionResponse,
  ListApprovalsResponse,
  SessionActionsResponse,
  newId,
  type ActionRecord,
  type Role,
} from '@caselens/contracts';
import {
  actions,
  and,
  approvals,
  asc,
  auditLog,
  cases,
  createDatabase,
  eq,
  member,
  runs,
  sql,
} from '@caselens/db';
import type { FixtureBusinessData } from '@caselens/fixtures';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createActionsService, createMockActionExecutor } from '../features/actions';
import { createSessionsService } from '../features/sessions';
import { AppError } from '../platform/errors';
import { API_PREFIX } from '../platform/http';
import { createLogger } from '../platform/logging';
import {
  HARBOR,
  actionBody,
  orderLike,
  publishOffers,
  refundCard,
  scriptedExecutor,
} from './action-support';
import { captureLogs, createAgentBed, waitFor, type AgentBed } from './agent-support';
import { serve, type Api } from './api-support';
import { insertActivePolicy } from './fixtures';
import { createTenant, type Tenant } from './integration';

// Other suites and earlier runs leave overdue approvals here, and the sweep takes a batch of the
// most overdue first. Nothing else is a century overdue, so the rows planted with it come first.
const CENTURY_SECONDS = 100 * 365 * 24 * 3_600;

const SERVER_ONLY = [
  'organizationId',
  'idempotencyKey',
  'requestHash',
  'argsHash',
  'attempt',
  'result',
  'targetRef',
  'actionRecordId',
];

const ORDER_REFS = Array.from({ length: 40 }, (_v, index) => `ORD-AP-${String(index)}`);
const BIG_ORDER_REFS = Array.from({ length: 5 }, (_v, index) => `ORD-APBIG-${String(index)}`);

const businessDataFor = (): FixtureBusinessData => ({
  ...HARBOR,
  orders: [
    ...HARBOR.orders,
    ...ORDER_REFS.map((ref) => orderLike(ref)),
    ...BIG_ORDER_REFS.map((ref) => orderLike(ref, 999_500)),
  ],
});

describe('approvals: queue, decisions and expiry', () => {
  let bed: AgentBed;
  let api: Api;
  let other: Tenant;
  let promoted: Tenant;
  const executor = scriptedExecutor();
  const answered: LightMyRequestResponse[] = [];
  const nextOrder = { plain: 0, big: 0 };

  const takeOrder = (kind: 'plain' | 'big'): string => {
    const refs = kind === 'plain' ? ORDER_REFS : BIG_ORDER_REFS;
    const ref = refs[nextOrder[kind]];
    nextOrder[kind] += 1;
    if (!ref) throw new Error(`No ${kind} order left`);
    return ref;
  };

  const db = () => bed.harness.database.db;

  const keep = (response: LightMyRequestResponse) => {
    answered.push(response);
    return response;
  };

  const decide = async (
    role: Role,
    approvalId: string,
    body: unknown,
    tenant: Tenant = bed.tenant,
  ): Promise<LightMyRequestResponse> =>
    keep(
      await api.post(
        `${API_PREFIX}/approvals/${approvalId}/decision`,
        await api.cookie(role, tenant),
        body,
      ),
    );

  const queue = async (role: Role, query = '', tenant: Tenant = bed.tenant) =>
    keep(await api.get(`${API_PREFIX}/approvals${query}`, await api.cookie(role, tenant)));

  const setCase = (caseId: string, values: Partial<typeof cases.$inferInsert>) =>
    db().update(cases).set(values).where(eq(cases.id, caseId));

  const pendingRefund = async (
    options: { tenant?: Tenant; amountMinor?: number; orderRef?: string } = {},
  ) => {
    const tenant = options.tenant ?? bed.tenant;
    const orderRef = options.orderRef ?? takeOrder('plain');
    const card = refundCard(options.amountMinor ?? 5_700, orderRef);
    const { caseId, sessionId } = await bed.newCase('HG-1002', tenant);
    await setCase(caseId, { orderRef, assigneeUserId: tenant.users.tier1.id });
    const rev = await publishOffers(api, tenant.organizationId, sessionId, { refund: card });
    const response = keep(
      await api.post(
        `${API_PREFIX}/sessions/${sessionId}/actions`,
        await api.cookie('tier1', tenant),
        actionBody('refund', card, rev),
      ),
    );
    expect(response.statusCode, response.body).toBe(202);
    const { action } = ActionResponse.parse(response.json());
    if (!action.approval) throw new Error('The pending action has no approval');
    return { caseId, sessionId, orderRef, action, approvalId: action.approval.id };
  };

  const recordOf = (response: LightMyRequestResponse): ActionRecord =>
    ActionResponse.parse(response.json()).action;

  const rowsOf = async (actionRecordId: string) => {
    const [action] = await db().select().from(actions).where(eq(actions.id, actionRecordId));
    const [approval] = await db()
      .select()
      .from(approvals)
      .where(eq(approvals.actionRecordId, actionRecordId));
    return { action, approval };
  };

  const auditOf = (sessionId: string) =>
    db()
      .select()
      .from(auditLog)
      .where(eq(auditLog.sessionId, sessionId))
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id));

  const typesOf = async (sessionId: string) => (await auditOf(sessionId)).map((row) => row.type);

  const expireNow = (approvalId: string, secondsAgo = 60) =>
    db()
      .update(approvals)
      .set({ expiresAt: sql`statement_timestamp() - ${secondsAgo} * interval '1 second'` })
      .where(eq(approvals.id, approvalId));

  beforeAll(async () => {
    bed = await createAgentBed();
    other = await createTenant(bed.harness);
    promoted = await createTenant(bed.harness);
    const businessData: Record<string, FixtureBusinessData> = { [bed.slug]: businessDataFor() };
    for (const tenant of [other, promoted]) {
      await insertActivePolicy(bed.harness, tenant.organizationId);
      const slug = await bed
        .runtime(createFakeRunner())
        .organizations.getSlug(tenant.organizationId);
      businessData[slug ?? ''] = businessDataFor();
    }
    api = await serve(bed, createFakeRunner(), {
      runtimeOptions: { businessData, actionExecutor: executor.port },
    });
  });

  beforeEach(() => {
    executor.reset();
  });

  afterAll(async () => {
    await api.close();
    await bed.close();
  });

  describe('a request above the requester limit', () => {
    it('opens a pending approval with the organization lifetime and the required role', async () => {
      const { action } = await pendingRefund();

      expect(action.status).toBe('pending_approval');
      expect(action.approval).toMatchObject({ requiredRole: 'tier2', status: 'pending' });
      const { approval } = await rowsOf(action.id);
      const lifetime = (approval?.expiresAt.getTime() ?? 0) - (approval?.createdAt.getTime() ?? 0);
      expect(Math.abs(lifetime - 86_400_000)).toBeLessThan(5_000);
    });
  });

  describe('approve', () => {
    it('executes through the executor with the stored arguments and records the approver', async () => {
      const { sessionId, action, approvalId, orderRef } = await pendingRefund();
      const calls = executor.calls.length;

      const response = await decide('tier2', approvalId, {
        decision: 'approve',
        reason: 'Damage confirmed by photo',
      });

      expect(response.statusCode, response.body).toBe(200);
      expect(recordOf(response)).toMatchObject({
        id: action.id,
        status: 'executed',
        approval: {
          id: approvalId,
          status: 'approved',
          decidedBy: { userId: bed.tenant.users.tier2.id },
          reason: 'Damage confirmed by photo',
        },
      });
      expect(executor.calls.slice(calls)).toEqual([
        {
          organizationId: bed.tenant.organizationId,
          idempotencyKey: action.id,
          action: {
            actionId: 'issueRefund',
            args: { orderId: orderRef, amountMinor: 5_700, currency: 'USD' },
            summary: `Refund 57.00 USD on order ${orderRef}`,
          },
        },
      ]);
      const sessionEvents = (await bed.eventsOf(sessionId)).filter((event) =>
        ['approval.updated', 'action.result'].includes(event.type),
      );
      expect(sessionEvents.map((event) => [event.type, event.payload])).toEqual([
        ['approval.updated', { approvalId, actionRecordId: action.id, status: 'approved' }],
        [
          'action.result',
          {
            actionRecordId: action.id,
            elementId: 'refund',
            actionId: 'issueRefund',
            status: 'executed',
          },
        ],
      ]);
      expect(await typesOf(sessionId)).toEqual([
        'approval.requested',
        'approval.approved',
        'action.executed',
      ]);
      const approved = (await auditOf(sessionId)).find((row) => row.type === 'approval.approved');
      expect(approved?.actorUserId).toBe(bed.tenant.users.tier2.id);
      expect(approved?.details).toMatchObject({
        committedRefundMinor: 0,
        policy: { versionId: bed.policyVersionId },
      });
    });

    it('fails after expires_at before any sweep has run, and only logs it', async () => {
      const { sessionId, action, approvalId } = await pendingRefund();
      await expireNow(approvalId);
      const calls = executor.calls.length;

      const response = await decide('tier2', approvalId, { decision: 'approve' });

      expect(response.statusCode, response.body).toBe(409);
      expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
      expect(executor.calls).toHaveLength(calls);
      const { action: row, approval } = await rowsOf(action.id);
      expect([row?.status, approval?.status]).toEqual(['pending_approval', 'pending']);
      expect(await typesOf(sessionId)).toEqual(['approval.requested']);
    });

    it('lets exactly one of two approvers deciding at the same time win', async () => {
      const { approvalId, action } = await pendingRefund();
      const calls = executor.calls.length;

      const both = await Promise.all([
        decide('tier2', approvalId, { decision: 'approve' }),
        decide('manager', approvalId, { decision: 'approve' }),
      ]);

      expect(both.map((response) => response.statusCode).sort()).toEqual([200, 409]);
      expect(executor.calls).toHaveLength(calls + 1);
      expect((await rowsOf(action.id)).action?.status).toBe('executed');
    });

    it.each([
      [{ decision: 'approve' }, 1],
      [{ decision: 'reject', reason: 'Outside the return window' }, 0],
    ] as const)(
      'answers 409 to %o sent again by the same person, and changes nothing a second time',
      async (decision, refunds) => {
        const { sessionId, action, approvalId } = await pendingRefund();
        const calls = executor.calls.length;
        const stored = async () => ({
          rows: await rowsOf(action.id),
          refunds: executor.calls.length - calls,
          audit: await auditOf(sessionId),
          events: await bed.eventsOf(sessionId),
        });
        expect((await decide('tier2', approvalId, decision)).statusCode).toBe(200);
        const once = await stored();
        expect(once.refunds).toBe(refunds);

        const again = await decide('tier2', approvalId, decision);

        expect(again.statusCode, again.body).toBe(409);
        expect(again.json()).toMatchObject({ error: { code: 'conflict' } });
        expect(await stored()).toEqual(once);
      },
    );

    it('records denied with 200 when the requester can no longer see the case', async () => {
      const { caseId, sessionId, action, approvalId } = await pendingRefund();
      await setCase(caseId, { assigneeUserId: null });
      const calls = executor.calls.length;

      const response = await decide('manager', approvalId, { decision: 'approve' });

      expect(response.statusCode, response.body).toBe(200);
      expect(recordOf(response)).toMatchObject({
        status: 'denied',
        denialReason: 'requester_not_authorized',
        approval: { status: 'approved' },
      });
      expect(executor.calls).toHaveLength(calls);
      const denial = (await auditOf(sessionId)).find((row) => row.type === 'action.denied');
      expect(denial).toMatchObject({
        subjectId: action.id,
        actorUserId: bed.tenant.users.manager.id,
        details: { reason: 'requester_not_authorized', stage: 'approval' },
      });
    });

    it('re-checks the cumulative refund total of the order under the order lock', async () => {
      const { sessionId, action, approvalId, orderRef } = await pendingRefund();
      const elsewhere = await bed.newCase('HG-1002');
      await db()
        .insert(actions)
        .values({
          id: newId('actionRecord'),
          organizationId: bed.tenant.organizationId,
          sessionId: elsewhere.sessionId,
          surfaceElementId: 'refund',
          actionId: 'issueRefund',
          args: { orderId: orderRef, amountMinor: 100, currency: 'USD' },
          argsHash: globalThis.crypto.randomUUID(),
          requestHash: globalThis.crypto.randomUUID(),
          summary: `Refund 1.00 USD on order ${orderRef}`,
          targetRef: orderRef,
          amountMinor: 100,
          currency: 'USD',
          requestedBy: bed.tenant.users.tier2.id,
          status: 'executed',
          idempotencyKey: globalThis.crypto.randomUUID(),
        });
      const calls = executor.calls.length;

      const response = await decide('tier2', approvalId, { decision: 'approve' });

      expect(response.statusCode, response.body).toBe(200);
      expect(recordOf(response)).toMatchObject({
        id: action.id,
        status: 'denied',
        denialReason: 'exceeds_refundable',
      });
      expect(executor.calls).toHaveLength(calls);
      const approved = (await auditOf(sessionId)).find((row) => row.type === 'approval.approved');
      expect(approved?.details).toMatchObject({ committedRefundMinor: 100 });
    });

    it('answers 409 on a case closed after the request, without an audit row', async () => {
      const { caseId, sessionId, action, approvalId } = await pendingRefund();
      await setCase(caseId, { status: 'closed' });

      const response = await decide('tier2', approvalId, { decision: 'approve' });

      expect(response.statusCode, response.body).toBe(409);
      expect((await rowsOf(action.id)).action?.status).toBe('pending_approval');
      expect(await typesOf(sessionId)).toEqual(['approval.requested']);
    });
  });

  describe('refusals', () => {
    it('refuses the requester approving their own request, even after a promotion', async () => {
      const { sessionId, action, approvalId } = await pendingRefund({ tenant: promoted });
      await db()
        .update(member)
        .set({ role: 'manager' })
        .where(
          and(
            eq(member.organizationId, promoted.organizationId),
            eq(member.userId, promoted.users.tier1.id),
          ),
        );
      const calls = executor.calls.length;

      const response = await decide('tier1', approvalId, { decision: 'approve' }, promoted);
      const again = await decide('tier1', approvalId, { decision: 'approve' }, promoted);

      expect(response.statusCode, response.body).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: 'action_denied', message: 'The action was denied: self_approval' },
      });
      expect(again.statusCode).toBe(403);
      expect(executor.calls).toHaveLength(calls);
      expect((await rowsOf(action.id)).action?.status).toBe('pending_approval');
      const refusals = (await auditOf(sessionId)).filter((row) => row.type === 'approval.refused');
      expect(refusals.map((row) => [row.actorUserId, row.details])).toEqual([
        [
          promoted.users.tier1.id,
          { reason: 'self_approval', decision: 'approve', actionId: 'issueRefund' },
        ],
      ]);
    });

    it('refuses an approval by an approver whose limit is below the cumulative amount', async () => {
      const { sessionId, action, approvalId } = await pendingRefund({
        orderRef: takeOrder('big'),
        amountMinor: 60_000,
      });
      expect(action.approval?.requiredRole).toBe('manager');
      const calls = executor.calls.length;

      const low = await decide('tier2', approvalId, { decision: 'approve' });

      expect(low.statusCode, low.body).toBe(403);
      expect(low.json()).toMatchObject({ error: { code: 'action_denied' } });
      expect(executor.calls).toHaveLength(calls);
      const refusals = (await auditOf(sessionId)).filter((row) => row.type === 'approval.refused');
      expect(refusals.map((row) => row.details)).toEqual([
        { reason: 'approver_limit', decision: 'approve', actionId: 'issueRefund' },
      ]);

      const enough = await decide('manager', approvalId, { decision: 'approve' });
      expect(enough.statusCode, enough.body).toBe(200);
      expect(recordOf(enough).status).toBe('executed');
    });

    it('answers 403 forbidden to tier1 and admin on both routes', async () => {
      const { approvalId } = await pendingRefund();

      const responses = [
        await queue('tier1'),
        await queue('admin'),
        await decide('tier1', approvalId, { decision: 'approve' }),
        await decide('admin', approvalId, { decision: 'approve' }),
      ];

      for (const response of responses) {
        expect(response.statusCode, response.body).toBe(403);
        expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
      }
    });

    it('answers the same 404 to a foreign or unknown approval, with no audit row', async () => {
      const { sessionId, approvalId } = await pendingRefund();

      const foreign = await decide('manager', approvalId, { decision: 'approve' }, other);
      const unknown = await decide('manager', newId('approval'), { decision: 'approve' });

      for (const response of [foreign, unknown]) {
        expect(response.statusCode, response.body).toBe(404);
        expect(response.json()).toMatchObject({
          error: { code: 'not_found', message: 'Approval not found' },
        });
      }
      expect(await typesOf(sessionId)).toEqual(['approval.requested']);
      const listed = ListApprovalsResponse.parse((await queue('manager', '', other)).json());
      expect(listed.items.map((item) => item.action.approval?.id)).not.toContain(approvalId);
    });

    it('answers 400 to a malformed decision', async () => {
      const { approvalId } = await pendingRefund();

      const responses = [
        await decide('tier2', approvalId, { decision: 'reject' }),
        await decide('tier2', approvalId, { decision: 'approve', approvedBy: 'tier2' }),
        await decide('tier2', 'apr_123', { decision: 'approve' }),
      ];

      for (const response of responses) {
        expect(response.statusCode, response.body).toBe(400);
        expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
      }
    });
  });

  describe('reject', () => {
    // ADR 0013 S5 amendment: the approver's limit applies to approve only.
    it('lets an approver below the limit reject, and starts no run', async () => {
      const { sessionId, action, approvalId } = await pendingRefund({
        orderRef: takeOrder('big'),
        amountMinor: 60_000,
      });
      expect(action.approval?.requiredRole).toBe('manager');
      const calls = executor.calls.length;

      const response = await decide('tier2', approvalId, { decision: 'reject', reason: 'No' });

      expect(response.statusCode, response.body).toBe(200);
      expect(recordOf(response)).toMatchObject({
        status: 'rejected',
        approval: { status: 'rejected', decidedBy: { userId: bed.tenant.users.tier2.id } },
      });
      expect(executor.calls).toHaveLength(calls);
      expect(await db().select().from(runs).where(eq(runs.sessionId, sessionId))).toEqual([]);
      expect(await typesOf(sessionId)).toEqual(['approval.requested', 'approval.rejected']);
    });

    it('refuses the requester rejecting on the approver path, even after a promotion', async () => {
      const promote = (role: Role) =>
        db()
          .update(member)
          .set({ role })
          .where(
            and(
              eq(member.organizationId, promoted.organizationId),
              eq(member.userId, promoted.users.tier1.id),
            ),
          );
      await promote('tier1');
      const { sessionId, action, approvalId } = await pendingRefund({ tenant: promoted });
      await promote('manager');

      const response = await decide(
        'tier1',
        approvalId,
        { decision: 'reject', reason: 'Mine' },
        promoted,
      );

      expect(response.statusCode, response.body).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: 'action_denied', message: 'The action was denied: self_approval' },
      });
      expect((await rowsOf(action.id)).action?.status).toBe('pending_approval');
      expect(await typesOf(sessionId)).toEqual(['approval.requested', 'approval.refused']);
    });

    it('by an approver records the rejection and starts no run', async () => {
      const { sessionId, action, approvalId } = await pendingRefund();
      const calls = executor.calls.length;

      const response = await decide('tier2', approvalId, {
        decision: 'reject',
        reason: 'Outside the return window',
      });

      expect(response.statusCode, response.body).toBe(200);
      expect(recordOf(response)).toMatchObject({
        status: 'rejected',
        decisionReason: null,
        approval: {
          status: 'rejected',
          reason: 'Outside the return window',
          decidedBy: { userId: bed.tenant.users.tier2.id },
        },
      });
      expect(executor.calls).toHaveLength(calls);
      expect(await db().select().from(runs).where(eq(runs.sessionId, sessionId))).toEqual([]);
      const updates = (await bed.eventsOf(sessionId)).filter(
        (event) => event.type === 'approval.updated',
      );
      expect(updates.map((event) => event.payload)).toEqual([
        { approvalId, actionRecordId: action.id, status: 'rejected' },
      ]);
      expect(await typesOf(sessionId)).toEqual(['approval.requested', 'approval.rejected']);
      const again = await decide('manager', approvalId, { decision: 'approve' });
      expect(again.statusCode).toBe(409);
    });

    it('by the requester stores the reason inside the caller transaction', async () => {
      const { sessionId, action, approvalId } = await pendingRefund();
      const { runtime } = api;
      const withdraw = (principal: ReturnType<AgentBed['principal']>, reason: string) =>
        runtime.sessions.inLockedTransaction(bed.tenant.organizationId, sessionId, (tx) =>
          runtime.actions.rejectOwnRequest(tx, principal, {
            sessionId,
            actionRecordId: action.id,
            reason,
            requestId: 'req-withdraw',
          }),
        );

      await expect(withdraw(bed.principal('tier2'), 'Not mine')).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(withdraw(bed.principal('tier1'), '   ')).rejects.toBeInstanceOf(AppError);
      const stored = await withdraw(bed.principal('tier1'), 'The customer withdrew the claim');

      expect(stored.row).toMatchObject({
        status: 'rejected',
        decisionReason: 'The customer withdrew the claim',
      });
      expect(stored.approval).toMatchObject({
        id: approvalId,
        status: 'rejected',
        decidedBy: bed.tenant.users.tier1.id,
        reason: null,
      });
      await expect(withdraw(bed.principal('tier1'), 'Again')).rejects.toMatchObject({
        code: 'conflict',
      });
      expect(await typesOf(sessionId)).toEqual(['approval.requested', 'action.rejected']);
      const listed = SessionActionsResponse.parse(
        (
          await api.get(`${API_PREFIX}/sessions/${sessionId}/actions`, await api.cookie('tier1'))
        ).json(),
      );
      expect(listed.actions[0]).toMatchObject({
        status: 'rejected',
        decisionReason: 'The customer withdrew the claim',
      });
    });
  });

  describe('the queue', () => {
    it('lists pending approvals of its own organization, oldest first, page by page', async () => {
      const first = await pendingRefund();
      const second = await pendingRefund();
      const theirs = await pendingRefund({ tenant: other });

      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
        const response = await queue('tier2', query);
        expect(response.statusCode, response.body).toBe(200);
        const page = ListApprovalsResponse.parse(response.json());
        expect(page.items.length).toBeLessThanOrEqual(2);
        for (const item of page.items) {
          expect(item.action.status).toBe('pending_approval');
          seen.push(item.action.approval?.id ?? '');
        }
        cursor = page.nextCursor;
      } while (cursor !== null);

      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).not.toContain(theirs.approvalId);
      expect(seen.indexOf(first.approvalId)).toBeGreaterThanOrEqual(0);
      expect(seen.indexOf(second.approvalId)).toBeGreaterThan(seen.indexOf(first.approvalId));
      const firstItem = ListApprovalsResponse.parse(
        (await queue('tier2', '?limit=100')).json(),
      ).items.find((item) => item.action.approval?.id === first.approvalId);
      expect(firstItem).toMatchObject({
        caseId: first.caseId,
        action: { requestedBy: { userId: bed.tenant.users.tier1.id } },
      });
      expect(firstItem?.caseRef).toMatch(/^HG-1002-/);
    });

    it('filters by status', async () => {
      const { approvalId } = await pendingRefund();
      await decide('tier2', approvalId, { decision: 'reject', reason: 'Duplicate claim' });

      const rejected = ListApprovalsResponse.parse(
        (await queue('manager', '?status=rejected&limit=100')).json(),
      );
      const pending = ListApprovalsResponse.parse((await queue('manager', '?limit=100')).json());

      expect(rejected.items.map((item) => item.action.approval?.id)).toContain(approvalId);
      expect(pending.items.map((item) => item.action.approval?.id)).not.toContain(approvalId);
      expect((await queue('manager', '?status=pending_approval')).statusCode).toBe(400);
    });
  });

  describe('the earlier refunds on the order of a request (M14)', () => {
    const plantRefund = async (
      orderRef: string,
      amountMinor: number,
      status: 'executed' | 'executing' | 'failed' | 'rejected',
      tenant: Tenant = bed.tenant,
    ) => {
      const { sessionId } = await bed.newCase('HG-1002', tenant);
      await db()
        .insert(actions)
        .values({
          id: newId('actionRecord'),
          organizationId: tenant.organizationId,
          sessionId,
          surfaceElementId: 'refund',
          actionId: 'issueRefund',
          args: { orderId: orderRef, amountMinor, currency: 'USD' },
          argsHash: globalThis.crypto.randomUUID(),
          requestHash: globalThis.crypto.randomUUID(),
          summary: `Refund on order ${orderRef}`,
          targetRef: orderRef,
          amountMinor,
          currency: 'USD',
          requestedBy: tenant.users.tier2.id,
          status,
          idempotencyKey: globalThis.crypto.randomUUID(),
        });
    };

    const itemOf = async (approvalId: string, status = 'pending') => {
      const response = await queue('manager', `?status=${status}&limit=100`);
      expect(response.statusCode, response.body).toBe(200);
      const item = ListApprovalsResponse.parse(response.json()).items.find(
        ({ action }) => action.approval?.id === approvalId,
      );
      if (!item) throw new Error('The request is not listed');
      return item;
    };

    const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });

    it('is a real 0 with none, and never counts the request itself', async () => {
      const { approvalId } = await pendingRefund();

      expect((await itemOf(approvalId)).earlierRefunds).toEqual(usd(0));
    });

    it('adds one and two refunds, and leaves out failed, rejected and foreign ones', async () => {
      const { approvalId, orderRef } = await pendingRefund();
      await plantRefund(orderRef, 600, 'executed');
      expect((await itemOf(approvalId)).earlierRefunds).toEqual(usd(600));

      await plantRefund(orderRef, 250, 'executed');
      await plantRefund(orderRef, 10, 'failed');
      await plantRefund(orderRef, 20, 'rejected');
      await plantRefund(takeOrder('plain'), 40, 'executed');
      await plantRefund(orderRef, 80, 'executed', other);

      expect((await itemOf(approvalId)).earlierRefunds).toEqual(usd(850));
    });

    it('is what the limit check adds, refunds that wait or are being carried out included', async () => {
      const { approvalId, sessionId, orderRef } = await pendingRefund({
        orderRef: takeOrder('big'),
        amountMinor: 6_000,
      });
      await plantRefund(orderRef, 600, 'executed');
      await plantRefund(orderRef, 50, 'executing');
      const waiting = await pendingRefund({ orderRef, amountMinor: 7_000 });

      const shown = (await itemOf(approvalId)).earlierRefunds;
      expect(shown).toEqual(usd(7_650));
      expect((await itemOf(waiting.approvalId)).earlierRefunds).toEqual(usd(6_650));

      const response = await decide('manager', approvalId, { decision: 'approve' });
      expect(response.statusCode, response.body).toBe(200);
      const approved = (await auditOf(sessionId)).find((row) => row.type === 'approval.approved');
      expect(approved?.details).toMatchObject({ committedRefundMinor: shown?.amountMinor });
    });

    it('is absent for an action that is not a refund', async () => {
      const { sessionId } = await bed.newCase('HG-1002');
      const actionRecordId = newId('actionRecord');
      const approvalId = newId('approval');
      await db()
        .insert(actions)
        .values({
          id: actionRecordId,
          organizationId: bed.tenant.organizationId,
          sessionId,
          surfaceElementId: 'note',
          actionId: 'addNote',
          args: { body: 'Called the customer.' },
          argsHash: globalThis.crypto.randomUUID(),
          requestHash: globalThis.crypto.randomUUID(),
          summary: 'Add this note to the case',
          requestedBy: bed.tenant.users.tier1.id,
          status: 'pending_approval',
          idempotencyKey: globalThis.crypto.randomUUID(),
        });
      await db()
        .insert(approvals)
        .values({
          id: approvalId,
          organizationId: bed.tenant.organizationId,
          actionRecordId,
          requiredRole: 'tier2',
          status: 'pending',
          expiresAt: sql`statement_timestamp() + interval '1 hour'`,
        });

      expect(await itemOf(approvalId)).not.toHaveProperty('earlierRefunds');
    });
  });

  describe('the expiry sweep (ADR 0007 amendment)', () => {
    it('expires only its own organization when scoped, as the system', async () => {
      const own = await pendingRefund();
      const theirs = await pendingRefund({ tenant: other });
      await expireNow(own.approvalId);
      await expireNow(theirs.approvalId);

      await api.runtime.actions.expireApprovalsInOrganization(bed.tenant.organizationId);

      expect(await rowsOf(own.action.id)).toMatchObject({
        action: { status: 'expired' },
        approval: { status: 'expired', decidedBy: null },
      });
      expect(await rowsOf(theirs.action.id)).toMatchObject({
        action: { status: 'pending_approval' },
        approval: { status: 'pending' },
      });
      expect(await typesOf(theirs.sessionId)).toEqual(['approval.requested']);
      const expired = (await auditOf(own.sessionId)).find((row) => row.type === 'approval.expired');
      expect(expired).toMatchObject({
        organizationId: bed.tenant.organizationId,
        actorUserId: null,
        subjectType: 'approval',
        subjectId: own.approvalId,
        requestId: 'approval-expiry',
        details: { actionRecordId: own.action.id },
      });
      const updates = (await bed.eventsOf(own.sessionId)).filter(
        (event) => event.type === 'approval.updated',
      );
      expect(updates.map((event) => event.payload)).toEqual([
        { approvalId: own.approvalId, actionRecordId: own.action.id, status: 'expired' },
      ]);
      const decided = await decide('tier2', own.approvalId, { decision: 'approve' });
      expect(decided.statusCode).toBe(409);
    });

    it('reaches every organization from the timer and leaves unexpired approvals pending', async () => {
      const own = await pendingRefund();
      const theirs = await pendingRefund({ tenant: other });
      const fresh = await pendingRefund({ tenant: other });
      await expireNow(own.approvalId, CENTURY_SECONDS);
      await expireNow(theirs.approvalId, CENTURY_SECONDS);

      api.runtime.actions.startExpirySweep(3_600_000);
      try {
        await waitFor(async () => {
          const [a, b] = [await rowsOf(own.action.id), await rowsOf(theirs.action.id)];
          return a.approval?.status === 'expired' && b.approval?.status === 'expired';
        });
      } finally {
        await api.runtime.actions.stopExpirySweep();
      }

      for (const planted of [own, theirs]) {
        const types = await typesOf(planted.sessionId);
        expect(types).toEqual(['approval.requested', 'approval.expired']);
      }
      const theirAudit = (await auditOf(theirs.sessionId)).at(-1);
      expect(theirAudit?.organizationId).toBe(other.organizationId);
      expect((await rowsOf(fresh.action.id)).approval?.status).toBe('pending');
    });

    it('ends before the pool closes, without a failure line, and leaves the rest pending (B126)', async () => {
      const planted = [await pendingRefund(), await pendingRefund(), await pendingRefund()];
      for (const { approvalId } of planted) await expireNow(approvalId, CENTURY_SECONDS);
      const { runtime } = api;
      const pool = createDatabase(bed.harness.appUrl, { maxConnections: 2 });
      const logs = captureLogs();
      const entered = Promise.withResolvers<undefined>();
      const gate = Promise.withResolvers<undefined>();
      const sweeper = createActionsService(pool.db, {
        ...runtime,
        sessions: createSessionsService(pool.db, { cases: runtime.cases }),
        logger: createLogger({ log: { level: 'info' } }, logs.stream),
        members: bed.harness.auth.port,
        executor: createMockActionExecutor(),
        events: {
          appendServerEvent: async (tx, event) => {
            entered.resolve(undefined);
            await gate.promise;
            return runtime.events.appendServerEvent(tx, event);
          },
        },
      });

      sweeper.startExpirySweep(3_600_000);
      await entered.promise;
      const closed = sweeper.stopExpirySweep().then(() => pool.close());
      gate.resolve(undefined);
      await closed;

      const statuses = await Promise.all(
        planted.map(async ({ action }) => (await rowsOf(action.id)).approval?.status),
      );
      expect(logs.lines).toEqual([]);
      expect(statuses.toSorted()).toEqual(['expired', 'pending', 'pending']);

      await runtime.actions.expireApprovalsInOrganization(bed.tenant.organizationId);
    });

    it('keeps sweeping after one approval fails, and logs it with ids and an error code', async () => {
      const broken = await pendingRefund();
      const healthy = await pendingRefund();
      await expireNow(broken.approvalId, 120);
      await expireNow(healthy.approvalId, 60);
      const { runtime } = api;
      const logs = captureLogs();
      const sweeper = createActionsService(db(), {
        ...runtime,
        logger: createLogger({ log: { level: 'info' } }, logs.stream),
        members: bed.harness.auth.port,
        executor: createMockActionExecutor(),
        events: {
          appendServerEvent: (tx, event) =>
            event.sessionId === broken.sessionId
              ? Promise.reject(
                  new Error('Failed query: insert, params: customer text', {
                    cause: Object.assign(new Error('could not write'), { code: 'XX000' }),
                  }),
                )
              : runtime.events.appendServerEvent(tx, event),
        },
      });

      await expect(sweeper.expireApprovalsInOrganization(bed.tenant.organizationId)).resolves.toBe(
        1,
      );

      expect((await rowsOf(healthy.action.id)).approval?.status).toBe('expired');
      expect(await rowsOf(broken.action.id)).toMatchObject({
        action: { status: 'pending_approval' },
        approval: { status: 'pending' },
      });
      expect(await typesOf(broken.sessionId)).toEqual(['approval.requested']);
      const failure = logs.lines.find((line) => line.msg === 'approval could not be expired');
      expect(failure).toMatchObject({
        organizationId: bed.tenant.organizationId,
        sessionId: broken.sessionId,
        approvalId: broken.approvalId,
        actionRecordId: broken.action.id,
        errorCode: 'XX000',
      });
      expect(JSON.stringify(logs.lines)).not.toContain('customer text');

      await runtime.actions.expireApprovalsInOrganization(bed.tenant.organizationId);
      expect((await rowsOf(broken.action.id)).approval?.status).toBe('expired');
    });
  });

  it('never answers with a server-only field', () => {
    expect(answered.length).toBeGreaterThan(30);
    for (const response of answered) {
      for (const field of SERVER_ONLY) expect(response.body).not.toContain(`"${field}"`);
    }
  });
});
