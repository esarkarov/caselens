import { newId, type Case, type SessionActionsResponse } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import type { Approval } from '../models/approval';
import type { DecisionOutcome } from '../models/decision-outcome';
import { createApprovalRequest } from '../testing/approval-request';
import { sendDecision, type SendDecisionPorts } from './send-decision';

const approvalId = newId('approval');
const BEFORE = Date.parse('2026-12-15T09:29:59.000Z');
const AFTER = Date.parse('2026-12-15T09:30:01.000Z');

const approvalRequest = createApprovalRequest({
  approval: { id: approvalId, expiresAt: '2026-12-15T09:30:00.000Z' },
});

const found = (status: Case['status'] = 'open'): Case => ({
  id: approvalRequest.caseId,
  externalRef: approvalRequest.caseRef,
  type: 'damaged_item',
  status,
  assigneeUserId: null,
  orderRef: null,
  customerRef: 'CUS-1',
  subject: 'A broken lamp',
  createdAt: '2026-12-14T09:00:00.000Z',
  updatedAt: '2026-12-14T09:00:00.000Z',
});

const fresh = (patch: Partial<Approval> = {}): SessionActionsResponse => {
  const { action } = approvalRequest;
  return {
    surfaceRev: null,
    offers: [],
    actions: [{ ...action, approval: action.approval && { ...action.approval, ...patch } }],
  };
};

const REFUSAL = new Error('refused');

/** Every call is written down in order; a port that a test does not give fails it. */
function fakes(given: Partial<SendDecisionPorts>) {
  const calls: unknown[][] = [];
  const unexpected = (name: string) => () => {
    throw new Error(`${name} was not expected`);
  };
  const ports: SendDecisionPorts = {
    decide: (id, request) => {
      calls.push(['decide', id, request]);
      return (given.decide ?? unexpected('decide'))(id, request);
    },
    readActions: (sessionId) => {
      calls.push(['readActions', sessionId]);
      return (given.readActions ?? unexpected('readActions'))(sessionId);
    },
    readCase: (caseId) => {
      calls.push(['readCase', caseId]);
      return (given.readCase ?? unexpected('readCase'))(caseId);
    },
    refusedOutcome: (error) => {
      calls.push(['refusedOutcome', error]);
      return (given.refusedOutcome ?? unexpected('refusedOutcome'))(error);
    },
    now: () => {
      calls.push(['now']);
      return (given.now ?? unexpected('now'))();
    },
  };
  return { ports, calls };
}

const conflicting = (given: Partial<SendDecisionPorts>) =>
  fakes({
    decide: () => Promise.reject(REFUSAL),
    refusedOutcome: () => 'conflict',
    readActions: () => Promise.resolve(fresh()),
    readCase: () => Promise.resolve(found()),
    now: () => BEFORE,
    ...given,
  });

const approve = (ports: SendDecisionPorts) =>
  sendDecision(ports, approvalRequest, approvalId, { decision: 'approve' });

describe('sendDecision', () => {
  it.each(['executed', 'executing', 'failed', 'rejected', 'expired'] as const)(
    'says what the record says: %s',
    async (status) => {
      const { ports, calls } = fakes({
        decide: () => Promise.resolve({ action: { ...approvalRequest.action, status } }),
      });

      await expect(approve(ports)).resolves.toEqual({ kind: status });
      expect(calls).toEqual([['decide', approvalId, { decision: 'approve' }]]);
    },
  );

  it('returns a refusal without a read', async () => {
    const { ports, calls } = fakes({
      decide: () => Promise.reject(REFUSAL),
      refusedOutcome: () => ({ kind: 'self_approval' }),
    });

    await expect(approve(ports)).resolves.toEqual({ kind: 'self_approval' });
    expect(calls).toEqual([
      ['decide', approvalId, { decision: 'approve' }],
      ['refusedOutcome', REFUSAL],
    ]);
  });

  it('reads the actions and the case once after a conflict', async () => {
    const { ports, calls } = conflicting({});

    await approve(ports);

    expect(calls).toEqual([
      ['decide', approvalId, { decision: 'approve' }],
      ['refusedOutcome', REFUSAL],
      ['readActions', approvalRequest.action.sessionId],
      ['readCase', approvalRequest.caseId],
      ['now'],
    ]);
  });

  it.each<[string, Partial<SendDecisionPorts>, DecisionOutcome]>([
    [
      'approved by someone else',
      {
        readActions: () =>
          Promise.resolve(
            fresh({
              status: 'approved',
              decidedBy: { userId: globalThis.crypto.randomUUID(), name: 'Casey Manager' },
            }),
          ),
      },
      { kind: 'already_decided', decision: 'approved', by: 'Casey Manager' },
    ],
    [
      'rejected by nobody it can name',
      { readActions: () => Promise.resolve(fresh({ status: 'rejected' })) },
      { kind: 'already_decided', decision: 'rejected', by: null },
    ],
    [
      'stored as expired',
      { readActions: () => Promise.resolve(fresh({ status: 'expired' })) },
      { kind: 'expired' },
    ],
    [
      'waiting on a closed case',
      { readCase: () => Promise.resolve(found('closed')) },
      { kind: 'closed' },
    ],
    ['waiting, for a reason it cannot see', {}, { kind: 'not_decidable' }],
    [
      'gone from the session',
      { readActions: () => Promise.resolve({ ...fresh(), actions: [] }) },
      { kind: 'not_decidable' },
    ],
  ])('explains a conflict for a request %s', async (_case, given, outcome) => {
    await expect(approve(conflicting(given).ports)).resolves.toEqual(outcome);
  });

  it.each(['readActions', 'readCase'] as const)(
    'never says approved when %s after a conflict fails',
    async (read) => {
      const { ports } = conflicting({
        [read]: () => Promise.reject(new TypeError('Failed to fetch')),
      });

      await expect(approve(ports)).resolves.toEqual({ kind: 'not_decidable' });
    },
  );

  it('calls a request expired by the time after the reads', async () => {
    let clock = BEFORE;
    const { ports } = conflicting({
      readCase: () => {
        clock = AFTER;
        return Promise.resolve(found());
      },
      now: () => clock,
    });

    await expect(approve(ports)).resolves.toEqual({ kind: 'expired' });
  });
});
