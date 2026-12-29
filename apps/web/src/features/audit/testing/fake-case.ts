import type { CATALOG_VERSION as CURRENT_CATALOG_VERSION } from '@caselens/catalog';
import {
  newId,
  type ActionRecord,
  type AuditEntry,
  type LogEntry,
  type ServerEvent,
  type Surface,
} from '@caselens/contracts';

/** The test double for one case: what its log, audit and action reads answer. */
const CATALOG_VERSION: typeof CURRENT_CATALOG_VERSION = '2026.12';

export const SUMMARY = 'Refund 57.00 USD on order ORD-91C0D4';
export const CARD_TITLE = 'Already approved by the manager';
export const CARD_ELEMENT = 'approved-by-manager';

const START = Date.parse('2026-12-14T09:00:00.000Z');
export const at = (second: number) => new Date(START + second * 1000).toISOString();

export const person = (name: string) => ({ userId: globalThis.crypto.randomUUID(), name });

const refundArgs = { orderId: 'ORD-91C0D4', amountMinor: 5700, currency: 'USD' };

function cardSurface(rev: number): Surface {
  const element = (id: string, type: string, props: Surface['elements'][string]['props']) => ({
    id,
    type,
    v: 1,
    props,
  });
  return {
    schemaVersion: 1,
    catalogVersion: CATALOG_VERSION,
    surfaceId: 'case-view',
    rev,
    root: 'root',
    elements: {
      root: { ...element('root', 'Stack', {}), children: ['intro', CARD_ELEMENT] },
      intro: element('intro', 'Text', { text: 'The lamp arrived broken.' }),
      [CARD_ELEMENT]: element(CARD_ELEMENT, 'ApprovalCard', {
        title: CARD_TITLE,
        rationale: 'The manager already said yes.',
        action: { actionId: 'issueRefund', args: refundArgs },
      }),
    },
    state: {},
  };
}

export interface FakeCase {
  readonly caseId: string;
  readonly sessionId: string;
  readonly entries: readonly LogEntry[];
  /** Newest first, as the API answers. */
  readonly audit: readonly AuditEntry[];
  readonly actions: readonly ActionRecord[];
  readonly requester: { readonly userId: string; readonly name: string };
  readonly approver: { readonly userId: string; readonly name: string };
}

export const REASON = 'The photos show an older crack.';

/** A run proposes a refund and a person rejects the proposal, so nothing is ever requested. */
export function rejectedProposal(): FakeCase {
  const base = approvedRefund();
  const createdAt = at(20);
  const [stored] = base.actions;
  if (stored === undefined) throw new Error('The case has no action.');
  const text = `Proposal rejected by ${base.requester.name} on 14 December 2026, 09:00 UTC: ${SUMMARY}. Reason: ${REASON}`;
  const patch: ServerEvent = {
    type: 'surface.patch',
    payload: {
      rev: 2,
      patch: {
        surfaceId: 'case-view',
        baseRev: 1,
        ops: [{ op: 'upsert', element: { id: CARD_ELEMENT, type: 'Text', v: 1, props: { text } } }],
      },
    },
  };
  const proposing = base.entries.slice(0, 7);
  const declined: AuditEntry = {
    id: newId('audit'),
    createdAt,
    type: 'action.declined',
    sessionId: base.sessionId,
    caseId: base.caseId,
    requestId: globalThis.crypto.randomUUID(),
    actor: base.requester,
    subjectType: 'action',
    subjectId: stored.id,
    details: { actionId: 'issueRefund' },
  };
  return {
    ...base,
    entries: [...proposing, { seq: proposing.length + 1, event: patch, createdAt }],
    audit: [declined, ...base.audit.filter(({ subjectType }) => subjectType === 'run')],
    actions: [
      {
        ...stored,
        status: 'rejected',
        createdAt,
        executedAt: null,
        decisionReason: REASON,
        approval: null,
      },
    ],
  };
}

/** A run proposes a refund, one person requests it, another approves it and the server runs it. */
export function approvedRefund(): FakeCase {
  const caseId = newId('case');
  const sessionId = newId('session');
  const runId = newId('run');
  const actionRecordId = newId('actionRecord');
  const approvalId = newId('approval');
  const requester = person('Avery Tier1');
  const approver = person('Blair Tier2');

  const events: readonly [number, ServerEvent][] = [
    [0, { type: 'run.started', payload: { runId } }],
    [
      1,
      {
        type: 'run.phase',
        payload: { runId, phase: 'gathering', label: 'The refund is approved' },
      },
    ],
    [2, { type: 'tool.started', payload: { runId, toolCallId: 'call-1', tool: 'getOrder' } }],
    [
      3,
      {
        type: 'tool.finished',
        payload: {
          runId,
          toolCallId: 'call-1',
          tool: 'getOrder',
          ok: true,
          rowCount: 1,
          summary: 'The order was refunded',
        },
      },
    ],
    [4, { type: 'text.delta', payload: { runId, text: 'I have refunded the order.' } }],
    [
      5,
      { type: 'surface.snapshot', payload: { rev: 1, surface: cardSurface(1), origin: 'agent' } },
    ],
    [6, { type: 'run.finished', payload: { runId, status: 'awaiting_user' } }],
    [20, { type: 'approval.updated', payload: { approvalId, actionRecordId, status: 'approved' } }],
    [
      21,
      {
        type: 'action.result',
        payload: {
          actionRecordId,
          elementId: CARD_ELEMENT,
          actionId: 'issueRefund',
          status: 'executed',
        },
      },
    ],
    [
      21,
      {
        type: 'surface.patch',
        payload: {
          rev: 2,
          patch: {
            surfaceId: 'case-view',
            baseRev: 1,
            ops: [
              {
                op: 'upsert',
                element: {
                  id: CARD_ELEMENT,
                  type: 'Text',
                  v: 1,
                  props: { text: `Done: ${SUMMARY}`, tone: 'success' },
                },
              },
            ],
          },
        },
      },
    ],
  ];

  const row = (
    second: number,
    type: string,
    patch: Pick<AuditEntry, 'actor' | 'subjectType' | 'subjectId'> & Partial<AuditEntry>,
  ): AuditEntry => ({
    id: newId('audit'),
    createdAt: at(second),
    type,
    sessionId,
    caseId,
    requestId: globalThis.crypto.randomUUID(),
    details: {},
    ...patch,
  });
  const ofRun = { actor: requester, subjectType: 'run', subjectId: runId };
  const ofAction = { actor: requester, subjectType: 'action', subjectId: actionRecordId };
  const audit = [
    row(0, 'run.started', ofRun),
    row(6, 'run.ended', { ...ofRun, details: { status: 'awaiting_user', errorCode: null } }),
    row(10, 'approval.requested', {
      ...ofAction,
      details: {
        actionId: 'issueRefund',
        requiredRole: 'tier2',
        committedRefundMinor: 0,
        policy: {
          versionId: newId('policyVersion'),
          refundApprovalLimitMinor: { tier1: 5000, tier2: 50_000 },
        },
      },
    }),
    row(20, 'approval.approved', {
      actor: approver,
      subjectType: 'approval',
      subjectId: approvalId,
      details: { actionId: 'issueRefund', requiredRole: 'tier2' },
    }),
    row(21, 'action.executed', { ...ofAction, details: { actionId: 'issueRefund' } }),
  ].reverse();

  return {
    caseId,
    sessionId,
    entries: events.map(([second, event], index) => ({
      seq: index + 1,
      event,
      createdAt: at(second),
    })),
    audit,
    actions: [
      {
        id: actionRecordId,
        sessionId,
        elementId: CARD_ELEMENT,
        actionId: 'issueRefund',
        args: refundArgs,
        status: 'executed',
        summary: SUMMARY,
        requestedBy: requester,
        createdAt: at(10),
        executedAt: at(21),
        denialReason: null,
        decisionReason: null,
        approval: {
          id: approvalId,
          requiredRole: 'tier2',
          status: 'approved',
          expiresAt: at(90_000),
          decidedBy: approver,
          decidedAt: at(20),
          reason: null,
        },
      },
    ],
    requester,
    approver,
  };
}
