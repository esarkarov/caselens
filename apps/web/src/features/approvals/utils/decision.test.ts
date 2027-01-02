import { describe, expect, it } from 'vitest';

import { CLOSED_REASON_WORDS } from '../constants/decision-words';
import type { DecisionOutcome, DecisionStanding, SignedInPerson } from '../models/decision';
import type { DecisionNotice } from '../models/queue';
import { createApprovalRequest } from '../testing/approval-request';
import {
  createDecisionMessage,
  describeDecisionControls,
  describeOutcome,
  describeResult,
  describeTypedReason,
  getDecisionStanding,
  getOutcomeTone,
  isOutcomeFinal,
  isOutcomeUnknown,
} from './decision';

const EXPIRES_AT = Date.parse('2026-12-15T09:30:00.000Z');
const BEFORE = EXPIRES_AT - 1;
const NONE_ANSWERED: ReadonlySet<string> = new Set();

const tier2: SignedInPerson = { userId: globalThis.crypto.randomUUID(), role: 'tier2' };
const requestedByTier2 = { requestedBy: { userId: tier2.userId, name: 'Blair Tier2' } };

const NO_APPROVAL = 'This request has no approval to decide.';
const ALREADY_ANSWERED = 'The server already answered for this request.';
const EXPIRED = 'Expired. It can no longer be decided.';
const ALREADY_DECIDED = 'Already decided.';

function withReasonWords(standing: DecisionStanding) {
  if (standing.kind !== 'closed') return standing;
  return { kind: standing.kind, why: CLOSED_REASON_WORDS[standing.reason] };
}

describe('getDecisionStanding', () => {
  it('is open for a person with the needed role', () => {
    expect(getDecisionStanding(createApprovalRequest(), tier2, NONE_ANSWERED, BEFORE)).toEqual({
      kind: 'open',
    });
  });

  it('lets a person below the needed role only reject', () => {
    const request = createApprovalRequest({ approval: { requiredRole: 'manager' } });
    expect(getDecisionStanding(request, tier2, NONE_ANSWERED, BEFORE)).toEqual({
      kind: 'reject_only',
      requiredRole: 'manager',
    });
  });

  it.each(['tier2', 'manager'] as const)(
    'lets nobody decide their own request, when it needs %s',
    (requiredRole) => {
      const request = createApprovalRequest({
        action: requestedByTier2,
        approval: { requiredRole },
      });
      expect(getDecisionStanding(request, tier2, NONE_ANSWERED, BEFORE)).toEqual({
        kind: 'own',
        requiredRole,
      });
    },
  );

  it.each([
    ['has no approval', { action: { approval: null } }, BEFORE, NO_APPROVAL],
    ['expires at this moment', {}, EXPIRES_AT, EXPIRED],
    ['is marked expired', { approval: { status: 'expired' } }, BEFORE, EXPIRED],
    ['is approved', { approval: { status: 'approved' } }, BEFORE, ALREADY_DECIDED],
    ['is rejected', { approval: { status: 'rejected' } }, BEFORE, ALREADY_DECIDED],
    ['is being carried out', { action: { status: 'executing' } }, BEFORE, ALREADY_DECIDED],
  ] as const)('is closed when the request %s', (_, changes, now, why) => {
    const standing = getDecisionStanding(createApprovalRequest(changes), tier2, NONE_ANSWERED, now);
    expect(withReasonWords(standing)).toEqual({ kind: 'closed', why });
  });

  describe('when several reasons apply', () => {
    it('names the answer of the server before the expiry', () => {
      const request = createApprovalRequest();
      const standing = getDecisionStanding(request, tier2, new Set([request.id]), EXPIRES_AT);
      expect(withReasonWords(standing)).toEqual({ kind: 'closed', why: ALREADY_ANSWERED });
    });

    it('names the expiry before the decision', () => {
      const request = createApprovalRequest({ approval: { status: 'approved' } });
      const standing = getDecisionStanding(request, tier2, NONE_ANSWERED, EXPIRES_AT);
      expect(withReasonWords(standing)).toEqual({ kind: 'closed', why: EXPIRED });
    });

    it('names the decision before the person who sent the request', () => {
      const request = createApprovalRequest({
        action: requestedByTier2,
        approval: { status: 'rejected' },
      });
      const standing = getDecisionStanding(request, tier2, NONE_ANSWERED, BEFORE);
      expect(withReasonWords(standing)).toEqual({ kind: 'closed', why: ALREADY_DECIDED });
    });
  });
});

type OutcomeKind = DecisionOutcome['kind'];

const FINAL: Readonly<{
  [Kind in OutcomeKind]: readonly [DecisionOutcome & { kind: Kind }, boolean];
}> = {
  sending: [{ kind: 'sending' }, false],
  executed: [{ kind: 'executed' }, true],
  executing: [{ kind: 'executing' }, true],
  failed: [{ kind: 'failed' }, true],
  rejected: [{ kind: 'rejected' }, true],
  denied: [{ kind: 'denied', reason: null }, true],
  self_approval: [{ kind: 'self_approval' }, false],
  approver_limit: [{ kind: 'approver_limit' }, false],
  refused: [{ kind: 'refused' }, false],
  forbidden: [{ kind: 'forbidden' }, false],
  not_verified: [{ kind: 'not_verified' }, false],
  signed_out: [{ kind: 'signed_out' }, false],
  gone: [{ kind: 'gone' }, true],
  invalid: [{ kind: 'invalid' }, false],
  already_decided: [{ kind: 'already_decided', decision: 'approved', by: null }, true],
  expired: [{ kind: 'expired' }, true],
  closed: [{ kind: 'closed' }, true],
  not_decidable: [{ kind: 'not_decidable' }, true],
  rate_limited: [{ kind: 'rate_limited', wait: 'in a moment' }, false],
  result_not_known: [{ kind: 'result_not_known' }, false],
  server_error: [{ kind: 'server_error' }, false],
  unexpected: [{ kind: 'unexpected' }, false],
  unreached: [{ kind: 'unreached' }, false],
};

describe('isOutcomeFinal', () => {
  it.each(Object.values(FINAL))('of %o is %s', (outcome, expected) => {
    expect(isOutcomeFinal(outcome)).toBe(expected);
  });
});

describe('isOutcomeUnknown', () => {
  it('is true only when the decision may have arrived without an answer', () => {
    const outcomes: DecisionOutcome[] = Object.values(FINAL).map(([outcome]) => outcome);

    expect(outcomes.filter(isOutcomeUnknown).map(({ kind }) => kind)).toEqual([
      'result_not_known',
      'server_error',
      'unexpected',
      'unreached',
    ]);
  });
});

describe('getOutcomeTone', () => {
  it.each(['result_not_known', 'server_error', 'unexpected', 'unreached'] as const)(
    'is a warning for %s: nobody knows whether it succeeded or failed',
    (kind) => {
      expect(getOutcomeTone({ kind })).toBe('warning');
    },
  );

  it.each(['failed', 'refused', 'forbidden', 'expired', 'closed', 'gone'] as const)(
    'is an error for %s, which the server answered',
    (kind) => {
      expect(getOutcomeTone({ kind })).toBe('problem');
    },
  );

  it('is a success only for an action that ran', () => {
    expect(getOutcomeTone({ kind: 'executed' })).toBe('success');
    expect(getOutcomeTone({ kind: 'executing' })).toBe('progress');
    expect(getOutcomeTone({ kind: 'sending' })).toBe('sending');
    expect(getOutcomeTone({ kind: 'rejected' })).toBe('progress');
  });
});

describe('describeDecisionControls', () => {
  it.each([
    ['USD', 5700, 'Refund 57.00 USD on order ORD-91C0D4', '57.00 USD on order ORD-91C0D4'],
    ['EUR', 41_050, 'Refund 410.50 EUR on order ORD-91C0D4', '410.50 EUR on order ORD-91C0D4'],
  ] as const)(
    'names the amount and the order of a refund in %s',
    (currency, amountMinor, summary, about) => {
      const args = { orderId: 'ORD-91C0D4', amountMinor, currency };
      const request = createApprovalRequest({ action: { args, summary } });

      expect(describeDecisionControls(request)).toEqual({
        approveLabel: 'Approve refund',
        rejectLabel: 'Reject refund',
        approveEffect: 'Approving runs the refund at once.',
        approveTitle: `Refund ${about}?`,
        approveText: 'The server runs it as soon as you approve.',
        rejectTitle: 'Reject this refund?',
        rejectText: `${about}. Nothing runs, and Avery Tier1 sees your reason.`,
      });
    },
  );

  it.each([
    [
      'sendReply',
      { body: 'Hello' },
      'reply',
      'Approving sends the reply at once.',
      'Send this reply to the customer?',
    ],
    [
      'escalateCase',
      { reason: 'Fraud' },
      'escalation',
      'Approving escalates the case at once.',
      'Escalate this case?',
    ],
    [
      'addNote',
      { body: 'Called' },
      'note',
      'Approving adds the note at once.',
      'Add this note to the case?',
    ],
  ] as const)('uses the summary of the server for %s', (actionId, args, noun, effect, title) => {
    const summary = 'What the server wrote';
    const request = createApprovalRequest({ action: { actionId, args, summary } });

    expect(describeDecisionControls(request)).toEqual({
      approveLabel: `Approve ${noun}`,
      rejectLabel: `Reject ${noun}`,
      approveEffect: effect,
      approveTitle: title,
      approveText: 'What the server wrote. The server runs it as soon as you approve.',
      rejectTitle: `Reject this ${noun}?`,
      rejectText: 'What the server wrote. Nothing runs, and Avery Tier1 sees your reason.',
    });
  });

  it('names the case when a refund can not be read and has no summary', () => {
    const request = createApprovalRequest({ action: { args: {}, summary: null } });

    expect(describeDecisionControls(request)).toMatchObject({
      approveTitle: 'Refund this order?',
      approveText: 'The request of case HG-1002. The server runs it as soon as you approve.',
      rejectText: 'The request of case HG-1002. Nothing runs, and Avery Tier1 sees your reason.',
    });
  });
});

describe('describeResult', () => {
  it.each([
    ['pending_approval', 'In progress. The result is not known yet.'],
    ['expired', 'Expired. Nobody decided it in time, and nothing ran.'],
    ['executed', 'Approved. The server ran the action.'],
    ['denied', 'Not done: the server denied this action.'],
  ] as const)('tells what became of a decided request that is %s', (status, words) => {
    const { outcome } = createApprovalRequest({
      action: { status },
      approval: { status: 'approved' },
    });
    expect(outcome && describeResult(outcome)).toBe(words);
  });
});

describe('a decision after an unexpected error', () => {
  const outcome = { kind: 'unexpected' } as const;

  it('names no cause and claims no result', () => {
    expect(describeOutcome(outcome)).toBe(
      'Something went wrong, so the result is not known. Check the case before you try again.',
    );
    expect(describeTypedReason(outcome)).toBe(
      'It is not known whether your reason was saved. You can copy it.',
    );
    expect(getOutcomeTone(outcome)).toBe('warning');
    expect(isOutcomeFinal(outcome)).toBe(false);
  });
});

describe('a decision that came too late', () => {
  it.each([
    ['approved', 'Casey Manager', 'Already decided: Casey Manager approved this request.'],
    ['rejected', 'Casey Manager', 'Already decided: Casey Manager rejected this request.'],
    ['approved', null, 'Already decided: this request was approved.'],
  ] as const)('is information that somebody else %s it (%s)', (decision, by, words) => {
    const outcome = { kind: 'already_decided', decision, by } as const;

    expect(getOutcomeTone(outcome)).toBe('progress');
    expect(describeOutcome(outcome)).toBe(`${words} Your decision changed nothing.`);
    expect(describeTypedReason(outcome)).toBe(
      'The reason you typed was not saved. You can copy it.',
    );
    expect(isOutcomeFinal(outcome)).toBe(true);
  });
});

describe('createDecisionMessage', () => {
  const SUMMARY = 'Refund 57.00 USD on order ORD-91C0D4';

  function createNotice(changes: Partial<DecisionNotice> = {}): DecisionNotice {
    return {
      id: 4,
      outcome: { kind: 'sending' },
      approvalRequest: createApprovalRequest({ action: { summary: SUMMARY } }),
      typedReason: null,
      ...changes,
    };
  }

  it.each([
    ['approve', `The server ran the action. ${SUMMARY}`],
    ['reject', `Nothing ran. ${SUMMARY}`],
  ] as const)('keeps room for the likely answer while it sends: %s', (kind, roomFor) => {
    expect(createDecisionMessage(createNotice(), { requestId: 'a', kind })).toEqual({
      id: 4,
      tone: 'sending',
      text: `Sending your decision… ${SUMMARY}`,
      roomFor,
    });
  });

  it.each([
    [{ kind: 'executed' }, 'success', 'Approved. The server ran the action.'],
    [{ kind: 'expired' }, 'problem', 'Not done: this request expired before your decision.'],
    [
      { kind: 'server_error' },
      'warning',
      'The server had an error, so the result is not known. Check the case before you try again.',
    ],
  ] as const)('names the request after the answer %o and keeps no room', (outcome, tone, words) => {
    const decisionInFlight = { requestId: 'a', kind: 'approve' } as const;

    expect(createDecisionMessage(createNotice({ outcome }), decisionInFlight)).toEqual({
      id: 4,
      tone,
      text: `${words} ${SUMMARY}`,
      roomFor: undefined,
    });
  });

  it('gives only the outcome when the server could not describe the request', () => {
    const notice = createNotice({
      outcome: { kind: 'rejected' },
      approvalRequest: createApprovalRequest({ action: { summary: null } }),
    });

    expect(createDecisionMessage(notice, null).text).toBe('Rejected. Nothing ran.');
  });
});
