import { createFakeRunner } from '@caselens/agent';
import { ActionResponse, SessionActionsResponse, newId, type Role } from '@caselens/contracts';
import {
  actions,
  and,
  approvals,
  asc,
  auditLog,
  cases,
  eq,
  events,
  sql,
  surfaces,
} from '@caselens/db';
import type { FixtureBusinessData } from '@caselens/fixtures';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { API_PREFIX } from '../platform/http';
import {
  HARBOR,
  actionBody,
  draftCard,
  interactionBody,
  offerSession,
  orderLike,
  publishOffers,
  refundCard,
  scriptedExecutor,
  type Card,
} from './action-support';
import { createAgentBed, waitFor, type AgentBed } from './agent-support';
import { serve, withoutRequestId, type Api } from './api-support';
import { insertActivePolicy } from './fixtures';
import { createTenant, type Tenant } from './integration';

const SERVER_ONLY = [
  'organizationId',
  'idempotencyKey',
  'requestHash',
  'argsHash',
  'attempt',
  'result',
  'targetRef',
];

describe('POST and GET /sessions/:id/actions', () => {
  let bed: AgentBed;
  let api: Api;
  let other: Tenant;
  const executor = scriptedExecutor();
  const answered: LightMyRequestResponse[] = [];

  const act = async (
    role: Role,
    sessionId: string,
    body: unknown,
    tenant?: Tenant,
  ): Promise<LightMyRequestResponse> => {
    const response = await api.post(
      `${API_PREFIX}/sessions/${sessionId}/actions`,
      await api.cookie(role, tenant),
      body,
    );
    answered.push(response);
    return response;
  };
  const list = async (role: Role, sessionId: string, tenant?: Tenant) => {
    const response = await api.get(
      `${API_PREFIX}/sessions/${sessionId}/actions`,
      await api.cookie(role, tenant),
    );
    answered.push(response);
    return response;
  };
  const rowsOf = (sessionId: string) =>
    bed.harness.database.db
      .select()
      .from(actions)
      .where(eq(actions.sessionId, sessionId))
      .orderBy(asc(actions.createdAt));
  const auditOf = (sessionId: string) =>
    bed.harness.database.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.sessionId, sessionId))
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id));
  const setCase = (caseId: string, values: Partial<typeof cases.$inferInsert>) =>
    bed.harness.database.db.update(cases).set(values).where(eq(cases.id, caseId));
  const onOrder = async (orderRef: string, cards: Record<string, Card>) => {
    const { caseId, sessionId } = await bed.newCase('HG-1002');
    await setCase(caseId, { orderRef });
    const rev = await publishOffers(api, bed.tenant.organizationId, sessionId, cards);
    return { caseId, sessionId, rev };
  };

  beforeAll(async () => {
    bed = await createAgentBed();
    other = await createTenant(bed.harness);
    await insertActivePolicy(bed.harness, other.organizationId);
    const otherSlug = await bed
      .runtime(createFakeRunner())
      .organizations.getSlug(other.organizationId);
    const businessData: Record<string, FixtureBusinessData> = {
      [bed.slug]: {
        ...HARBOR,
        orders: [
          ...HARBOR.orders,
          orderLike('ORD-RACE'),
          orderLike('ORD-MISC'),
          orderLike('ORD-REPEAT'),
          orderLike('ORD-BIG', 999_500),
          orderLike('ORD-LATER'),
          orderLike('ORD-KEYED'),
        ],
      },
      [otherSlug ?? '']: HARBOR,
    };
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

  describe('a forged request', () => {
    it('is refused when it edits the arguments, and only the stored ones are executed', async () => {
      const card = refundCard(500, 'ORD-MISC');
      const { sessionId, rev } = await onOrder('ORD-MISC', { refund: card });
      const calls = executor.calls.length;
      const honest = actionBody('refund', card, rev);

      const forged = await act('tier2', sessionId, {
        ...honest,
        args: { ...honest.args, amountMinor: 5700 },
      });

      expect(forged.statusCode, forged.body).toBe(400);
      expect(forged.json()).toMatchObject({ error: { code: 'validation_failed' } });
      expect(executor.calls).toHaveLength(calls);
      expect(await rowsOf(sessionId)).toEqual([]);

      const response = await act('tier2', sessionId, honest);
      expect(response.statusCode, response.body).toBe(200);
      expect(ActionResponse.parse(response.json()).action).toMatchObject({
        status: 'executed',
        args: { orderId: 'ORD-MISC', amountMinor: 500, currency: 'USD' },
        summary: 'Refund 5.00 USD on order ORD-MISC',
      });
      expect(executor.calls.at(-1)).toMatchObject({
        organizationId: bed.tenant.organizationId,
        action: { actionId: 'issueRefund', args: { amountMinor: 500 } },
      });
      const [row] = await rowsOf(sessionId);
      expect(executor.calls.at(-1)?.idempotencyKey).toBe(row?.id);
      expect(row?.idempotencyKey).not.toBe(row?.id);
    });

    it('patches the card, appends one action.result and audits the request and the result', async () => {
      const card = refundCard(300, 'ORD-MISC');
      const { sessionId, rev } = await onOrder('ORD-MISC', { refund: card });

      const response = await act('tier2', sessionId, actionBody('refund', card, rev));

      const id = ActionResponse.parse(response.json()).action.id;
      const results = (await bed.eventsOf(sessionId)).filter(
        (event) => event.type === 'action.result',
      );
      expect(results.map((event) => event.payload)).toEqual([
        { actionRecordId: id, elementId: 'refund', actionId: 'issueRefund', status: 'executed' },
      ]);
      const [surface] = await bed.harness.database.db
        .select()
        .from(surfaces)
        .where(eq(surfaces.sessionId, sessionId));
      expect(surface?.rev).toBe(rev + 1);
      expect(surface?.document.elements.refund).toMatchObject({
        type: 'Text',
        props: { text: 'Done: Refund 3.00 USD on order ORD-MISC', tone: 'success' },
      });
      expect((await auditOf(sessionId)).map((entry) => entry.type)).toEqual([
        'action.requested',
        'action.executed',
      ]);
    });
  });

  describe('a replayed request', () => {
    it('returns the stored result to the same actor without executing again', async () => {
      const card = draftCard('note', 'addNote', 'Customer called twice.');
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1001', { note: card });
      const body = actionBody('note', card, rev);
      const first = await act('tier2', sessionId, body);
      const calls = executor.calls.length;

      const again = await act('tier2', sessionId, body);

      expect(again.statusCode).toBe(first.statusCode);
      expect(again.json()).toEqual(first.json());
      expect(executor.calls).toHaveLength(calls);
    });

    it('answers 409 to another actor and to another request under the same key', async () => {
      const card = draftCard('email', 'sendReply', 'Your refund is on its way.');
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1001', { reply: card });
      const body = actionBody('reply', card, rev);
      await act('tier2', sessionId, body);

      const otherActor = await act('manager', sessionId, body);
      const otherRequest = await act('tier2', sessionId, { ...body, elementId: 'other' });

      expect(otherActor.statusCode, otherActor.body).toBe(409);
      expect(otherRequest.statusCode, otherRequest.body).toBe(409);
      expect(await rowsOf(sessionId)).toHaveLength(1);
      const refusals = (await auditOf(sessionId)).filter(
        (entry) => entry.type === 'action.not_offered',
      );
      expect(refusals.map((entry) => [entry.details, entry.actorUserId])).toEqual([
        [{ reason: 'replay_mismatch' }, bed.tenant.users.manager.id],
        [{ reason: 'replay_mismatch' }, bed.tenant.users.tier2.id],
      ]);
    });
  });

  describe('the stored surface', () => {
    it('answers 409 to a stale revision, and only logs it', async () => {
      const card = refundCard(200);
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });
      await publishOffers(api, bed.tenant.organizationId, sessionId, { refund: card });

      const response = await act('tier2', sessionId, actionBody('refund', card, rev));

      expect(response.statusCode, response.body).toBe(409);
      expect(await rowsOf(sessionId)).toEqual([]);
      expect(await auditOf(sessionId)).toEqual([]);
    });

    it('answers 404 to an unknown surface or element and audits it once per actor and reason', async () => {
      const card = refundCard(200);
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });
      const body = actionBody('refund', card, rev);

      const surface = await act('tier2', sessionId, { ...body, surfaceId: 'another-view' });
      const element = await act('tier2', sessionId, { ...body, elementId: 'refund-two' });
      const notAnOffer = await act('tier2', sessionId, { ...body, elementId: 'root' });
      const elementAgain = await act('tier2', sessionId, { ...body, elementId: 'refund-two' });

      expect([surface, element, notAnOffer, elementAgain].map((r) => r.statusCode)).toEqual([
        404, 404, 404, 404,
      ]);
      expect(
        (await auditOf(sessionId)).map((entry) => [entry.type, entry.subjectId, entry.details]),
      ).toEqual([
        ['action.not_offered', 'another-view/refund', { reason: 'unknown_surface' }],
        ['action.not_offered', 'case-view/refund-two', { reason: 'unknown_element' }],
        ['action.not_offered', 'case-view/root', { reason: 'unknown_element' }],
      ]);
    });
  });

  describe('visibility', () => {
    it('answers 404 for a hidden case and another organization, with no audit row', async () => {
      const card = refundCard(200);
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });
      const body = actionBody('refund', card, rev);

      const hidden = await act('tier1', sessionId, body);
      const foreign = await act('manager', sessionId, body, other);
      const foreignList = await list('manager', sessionId, other);
      const admin = await act('admin', sessionId, body);

      expect([hidden, foreign, foreignList].map((r) => r.statusCode)).toEqual([404, 404, 404]);
      expect(admin.statusCode).toBe(403);
      expect(admin.json()).toMatchObject({ error: { code: 'forbidden' } });
      expect(await rowsOf(sessionId)).toEqual([]);
      expect(await auditOf(sessionId)).toEqual([]);
    });

    it('answers the list of a hidden case with 404 and refuses it to admin', async () => {
      const card = refundCard(200);
      const { sessionId } = await offerSession(bed, api, 'HG-1002', { refund: card });

      const hidden = await list('tier1', sessionId);
      const admin = await list('admin', sessionId);
      const visible = await list('tier2', sessionId);

      expect([hidden, admin, visible].map((r) => r.statusCode)).toEqual([404, 403, 200]);
      expect(hidden.json()).toMatchObject({ error: { code: 'not_found' } });
      expect(admin.json()).toMatchObject({ error: { code: 'forbidden' } });
      expect(hidden.body).not.toContain('refund');
      expect(admin.body).not.toContain('refund');
    });

    it('refuses an action, a decision and an interaction without an Origin header, and stores nothing', async () => {
      const card = draftCard('note', 'addNote', 'Sent without an origin.');
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1001', { note: card });
      const cookie = await api.cookie('tier2');
      const targets = [
        { url: `${API_PREFIX}/sessions/${sessionId}/actions`, body: actionBody('note', card, rev) },
        {
          url: `${API_PREFIX}/approvals/${newId('approval')}/decision`,
          body: { decision: 'approve' },
        },
        {
          url: `${API_PREFIX}/sessions/${sessionId}/interactions`,
          body: interactionBody('note', 'revise', { body: 'Shorter, please.' }, rev),
        },
      ];

      for (const { url, body } of targets) {
        const missing = await api.app.inject({
          method: 'POST',
          url,
          headers: { cookie, 'content-type': 'application/json' },
          payload: JSON.stringify(body),
        });
        const foreign = await api.post(url, cookie, body, { origin: 'http://evil.example' });
        answered.push(missing, foreign);

        expect(missing.statusCode, url).toBe(403);
        expect(withoutRequestId(missing), url).toEqual(withoutRequestId(foreign));
      }
      expect(await rowsOf(sessionId)).toEqual([]);
      expect(await auditOf(sessionId)).toEqual([]);
      const allowed = await act('tier2', sessionId, actionBody('note', card, rev));
      expect(allowed.statusCode, allowed.body).toBe(200);
    });

    it('answers 409 on a closed case but still replays a stored key', async () => {
      const card = draftCard('note', 'addNote', 'Closing notes.');
      const second = draftCard('note', 'addNote', 'A second note.');
      const { caseId, sessionId, rev } = await offerSession(bed, api, 'HG-1001', {
        note: card,
        second,
      });
      const stored = actionBody('note', card, rev);
      const first = await act('tier2', sessionId, stored);
      await setCase(caseId, { status: 'closed' });

      const fresh = await act('tier2', sessionId, actionBody('second', second, rev + 1));
      const replayed = await act('tier2', sessionId, stored);

      expect(fresh.statusCode, fresh.body).toBe(409);
      expect(replayed.statusCode).toBe(first.statusCode);
      expect(await rowsOf(sessionId)).toHaveLength(1);
      const offers = SessionActionsResponse.parse((await list('tier2', sessionId)).json()).offers;
      expect(offers.map((offer) => offer.blocked)).toEqual(['case_closed']);
    });
  });

  describe('rules and limits', () => {
    it('denies with 403 action_denied, records the reason and answers an identical repeat with the stored denial', async () => {
      const card = refundCard(5_800);
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });

      const first = await act('tier2', sessionId, actionBody('refund', card, rev));
      const again = await act('tier2', sessionId, actionBody('refund', card, rev));

      for (const response of [first, again]) {
        expect(response.statusCode, response.body).toBe(403);
        expect(response.json()).toMatchObject({
          error: {
            code: 'action_denied',
            message: 'The action was denied: exceeds_refundable',
          },
        });
      }
      const listed = SessionActionsResponse.parse((await list('tier2', sessionId)).json());
      expect(listed.actions.map((action) => [action.status, action.denialReason])).toEqual([
        ['denied', 'exceeds_refundable'],
      ]);
      expect(listed.offers).toMatchObject([{ elementId: 'refund', blocked: 'exceeds_refundable' }]);
      const denials = (await auditOf(sessionId)).filter((entry) => entry.type === 'action.denied');
      expect(denials.map((entry) => entry.details)).toMatchObject([
        { reason: 'exceeds_refundable', actionId: 'issueRefund' },
      ]);
    });

    it('denies a refund above every role limit', async () => {
      const card = refundCard(600_000, 'ORD-BIG');
      const { sessionId, rev } = await onOrder('ORD-BIG', { refund: card });

      const response = await act('manager', sessionId, actionBody('refund', card, rev));

      expect(response.statusCode, response.body).toBe(403);
      expect((await rowsOf(sessionId)).map((row) => row.denialReason)).toEqual([
        'exceeds_every_limit',
      ]);
    });

    it('does not refund the whole of HG-1002 in two parts without approval', async () => {
      const fifty = refundCard(5_000);
      const seven = refundCard(700);
      const { caseId, sessionId, rev } = await offerSession(bed, api, 'HG-1002', {
        fifty,
        seven,
      });
      await setCase(caseId, { assigneeUserId: bed.tenant.users.tier1.id });

      const first = await act('tier1', sessionId, actionBody('fifty', fifty, rev));
      const second = await act('tier1', sessionId, actionBody('seven', seven, rev + 1));

      expect(first.statusCode, first.body).toBe(200);
      expect(second.statusCode, second.body).toBe(202);
      expect(ActionResponse.parse(second.json()).action).toMatchObject({
        status: 'pending_approval',
        approval: { requiredRole: 'tier2', status: 'pending', decidedBy: null, decidedAt: null },
      });
      const requested = (await auditOf(sessionId)).find(
        (entry) => entry.type === 'approval.requested',
      );
      expect(requested?.details).toEqual({
        actionId: 'issueRefund',
        elementId: 'seven',
        requiredRole: 'tier2',
        committedRefundMinor: 5_000,
        policy: {
          versionId: bed.policyVersionId,
          refundApprovalLimitMinor: { tier1: 5_000, tier2: 50_000, manager: 500_000, admin: 0 },
        },
      });
    });

    it('counts only refunds of its own organization', async () => {
      const card = refundCard(5_000);
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card }, other);

      const response = await act('tier2', sessionId, actionBody('refund', card, rev), other);

      expect(response.statusCode, response.body).toBe(200);
      expect(ActionResponse.parse(response.json()).action.status).toBe('executed');
    });
  });

  describe('repeated denials (ADR 0013, 2026-12-22)', () => {
    const deniedRows = async (sessionId: string) =>
      (await rowsOf(sessionId)).map((row) => [row.status, row.requestedBy, row.denialReason]);
    const denialAudits = async (sessionId: string) =>
      (await auditOf(sessionId)).filter((entry) => entry.type === 'action.denied');

    it('is a new denial when the reason has changed', async () => {
      const card = refundCard(5_800);
      const { caseId, sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });

      const first = await act('tier2', sessionId, actionBody('refund', card, rev));
      await setCase(caseId, { orderRef: 'ORD-MISC' });
      const second = await act('tier2', sessionId, actionBody('refund', card, rev));

      expect(first.json()).toMatchObject({
        error: { message: 'The action was denied: exceeds_refundable' },
      });
      expect(second.json()).toMatchObject({
        error: { message: 'The action was denied: unknown_target' },
      });
      const tier2 = bed.tenant.users.tier2.id;
      expect(await deniedRows(sessionId)).toEqual([
        ['denied', tier2, 'exceeds_refundable'],
        ['denied', tier2, 'unknown_target'],
      ]);
      expect(await denialAudits(sessionId)).toHaveLength(2);
    });

    it('is a new denial for another actor', async () => {
      const card = refundCard(5_800);
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });

      expect((await act('tier2', sessionId, actionBody('refund', card, rev))).statusCode).toBe(403);
      expect((await act('manager', sessionId, actionBody('refund', card, rev))).statusCode).toBe(
        403,
      );

      expect(await deniedRows(sessionId)).toEqual([
        ['denied', bed.tenant.users.tier2.id, 'exceeds_refundable'],
        ['denied', bed.tenant.users.manager.id, 'exceeds_refundable'],
      ]);
      expect((await denialAudits(sessionId)).map((entry) => entry.actorUserId)).toEqual([
        bed.tenant.users.tier2.id,
        bed.tenant.users.manager.id,
      ]);
    });

    it('runs the rules first, so a request that is now allowed executes', async () => {
      const card = refundCard(5_000, 'ORD-LATER');
      const { caseId, sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });
      const calls = executor.calls.length;

      const denied = await act('tier2', sessionId, actionBody('refund', card, rev));
      await setCase(caseId, { orderRef: 'ORD-LATER' });
      const allowed = await act('tier2', sessionId, actionBody('refund', card, rev));

      expect(denied.json()).toMatchObject({
        error: { message: 'The action was denied: unknown_target' },
      });
      expect(allowed.statusCode, allowed.body).toBe(200);
      expect(ActionResponse.parse(allowed.json()).action.status).toBe('executed');
      expect(executor.calls.length - calls).toBe(1);
    });

    it('stores one denial when identical requests arrive at once', async () => {
      const card = refundCard(5_800);
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });

      const answers = await Promise.all(
        Array.from({ length: 5 }, () => act('tier2', sessionId, actionBody('refund', card, rev))),
      );

      expect(answers.map((response) => response.statusCode)).toEqual([403, 403, 403, 403, 403]);
      expect(await deniedRows(sessionId)).toHaveLength(1);
      expect(await denialAudits(sessionId)).toHaveLength(1);
    });

    it('keeps no key for a repeated denial, and the key it was sent with executes at most once', async () => {
      const card = refundCard(5_000, 'ORD-KEYED');
      const { caseId, sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });
      const calls = executor.calls.length;
      const stored = actionBody('refund', card, rev);
      const repeated = actionBody('refund', card, rev);

      expect((await act('tier2', sessionId, stored)).statusCode).toBe(403);
      expect((await act('tier2', sessionId, repeated)).statusCode).toBe(403);
      expect((await rowsOf(sessionId)).map((row) => row.idempotencyKey)).toEqual([
        stored.idempotencyKey,
      ]);

      await setCase(caseId, { orderRef: 'ORD-KEYED' });
      const executed = await act('tier2', sessionId, repeated);
      const replayed = await act('tier2', sessionId, repeated);
      const fresh = await act('tier2', sessionId, actionBody('refund', card, rev));
      const first = await act('tier2', sessionId, stored);

      expect(executed.statusCode, executed.body).toBe(200);
      const { action } = ActionResponse.parse(executed.json());
      expect(action.status).toBe('executed');
      expect(replayed.statusCode).toBe(200);
      expect(ActionResponse.parse(replayed.json()).action.id).toBe(action.id);
      expect(fresh.statusCode, fresh.body).toBe(409);
      expect(first.json()).toMatchObject({
        error: { message: 'The action was denied: unknown_target' },
      });
      expect(executor.calls.length - calls).toBe(1);
      expect((await rowsOf(sessionId)).map((row) => [row.idempotencyKey, row.status])).toEqual([
        [stored.idempotencyKey, 'denied'],
        [repeated.idempotencyKey, 'executed'],
      ]);
    });
  });

  describe('repeats', () => {
    it('blocks an identical action while live and allows it after a rejection or a failure', async () => {
      const card = refundCard(5_700, 'ORD-REPEAT');
      const { caseId, sessionId, rev } = await onOrder('ORD-REPEAT', { a: card, b: card });
      await setCase(caseId, { assigneeUserId: bed.tenant.users.tier1.id });

      const pending = await act('tier1', sessionId, actionBody('a', card, rev));
      const blocked = await act('tier1', sessionId, actionBody('b', card, rev));
      expect([pending.statusCode, blocked.statusCode]).toEqual([202, 409]);
      const offers = SessionActionsResponse.parse((await list('tier1', sessionId)).json()).offers;
      expect(offers.map((offer) => offer.blocked)).toEqual([
        'already_requested',
        'already_requested',
      ]);

      const { id: rejectedId } = ActionResponse.parse(pending.json()).action;
      await bed.harness.database.db
        .update(actions)
        .set({ status: 'rejected' })
        .where(eq(actions.id, rejectedId));
      // Left pending, every later expiry sweep of this database would log a failure for it.
      await bed.harness.database.db
        .update(approvals)
        .set({ status: 'rejected' })
        .where(eq(approvals.actionRecordId, rejectedId));
      const afterRejection = await act('tier1', sessionId, actionBody('b', card, rev));
      expect(afterRejection.statusCode, afterRejection.body).toBe(202);

      const note = draftCard('note', 'addNote', 'Tried once.');
      const noted = await offerSession(bed, api, 'HG-1001', { note });
      executor.answerWith(() => Promise.resolve({ outcome: 'failed', result: { code: 'down' } }));
      const failed = await act('tier2', noted.sessionId, actionBody('note', note, noted.rev));
      executor.reset();
      const retried = await act('tier2', noted.sessionId, actionBody('note', note, noted.rev));

      expect(failed.statusCode).toBe(200);
      expect(ActionResponse.parse(failed.json()).action.status).toBe('failed');
      expect(retried.statusCode, retried.body).toBe(200);
      expect(ActionResponse.parse(retried.json()).action.status).toBe('executed');
    });

    it('answers 202 while executing and never calls the executor again on a repeat', async () => {
      const card = draftCard('chat', 'sendReply', 'We are on it.');
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1001', { reply: card });
      executor.answerWith(() => Promise.resolve({ outcome: 'unknown' }));
      const body = actionBody('reply', card, rev);

      const first = await act('tier2', sessionId, body);
      const calls = executor.calls.length;
      const again = await act('tier2', sessionId, body);
      const thrown = await offerSession(bed, api, 'HG-1001', { reply: card });
      executor.answerWith(() => Promise.reject(new Error('connection reset')));
      const afterThrow = await act(
        'tier2',
        thrown.sessionId,
        actionBody('reply', card, thrown.rev),
      );

      expect([first.statusCode, again.statusCode, afterThrow.statusCode]).toEqual([202, 202, 202]);
      expect(ActionResponse.parse(again.json()).action.status).toBe('executing');
      expect(executor.calls).toHaveLength(calls + 1);
      expect(ActionResponse.parse(afterThrow.json()).action.status).toBe('executing');
    });
  });

  describe('two recorders on one executing row', () => {
    it('record one result', async () => {
      const card = draftCard('note', 'addNote', 'Race me.');
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1001', { note: card });
      executor.answerWith(() => Promise.resolve({ outcome: 'unknown' }));
      const response = await act('tier2', sessionId, actionBody('note', card, rev));
      const { id } = ActionResponse.parse(response.json()).action;

      const settled = await Promise.all(
        [1, 2].map(() =>
          api.runtime.actions.settle(
            bed.tenant.organizationId,
            id,
            1,
            { outcome: 'done', result: { by: 'racer' } },
            'req-race',
          ),
        ),
      );

      expect(settled.filter(Boolean)).toHaveLength(1);
      const results = await bed.harness.database.db
        .select()
        .from(events)
        .where(and(eq(events.sessionId, sessionId), eq(events.type, 'action.result')));
      expect(results).toHaveLength(1);
      expect(
        await api.runtime.actions.settle(
          bed.tenant.organizationId,
          id,
          2,
          { outcome: 'failed', result: {} },
          'req-stale',
        ),
      ).toBe(false);
      expect((await rowsOf(sessionId)).map((row) => row.status)).toEqual(['executed']);
    });
  });

  describe('two sessions refunding one order at once', () => {
    it('let only one pass the cumulative limit', async () => {
      const card = refundCard(5_000, 'ORD-RACE');
      const one = await onOrder('ORD-RACE', { refund: card });
      const two = await onOrder('ORD-RACE', { refund: card });
      const { db } = bed.harness.database;
      let responses: LightMyRequestResponse[] = [];

      await db.transaction(async (tx) => {
        await tx.execute(sql`lock table actions in share row exclusive mode`);
        const sent = Promise.all(
          [one, two].map(({ sessionId, rev }) =>
            act('tier2', sessionId, actionBody('refund', card, rev)),
          ),
        );
        await waitFor(async () => {
          const result = await db.execute<{ waiting: string }>(sql`
            select count(*) as waiting from pg_locks
            where not granted and (locktype = 'advisory' or relation = 'actions'::regclass)`);
          return Number(result.rows[0]?.waiting ?? 0) >= 2;
        });
        void sent.then((all) => {
          responses = all;
        });
      });
      await waitFor(() => responses.length === 2);

      expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 403]);
      const rows = [...(await rowsOf(one.sessionId)), ...(await rowsOf(two.sessionId))];
      expect(rows.map((row) => [row.status, row.denialReason]).sort()).toEqual([
        ['denied', 'exceeds_refundable'],
        ['executed', null],
      ]);
    });
  });

  it('never answers with a server-only field', () => {
    expect(answered.length).toBeGreaterThan(20);
    for (const response of answered) {
      for (const field of SERVER_ONLY) expect(response.body).not.toContain(`"${field}"`);
    }
  });
});
