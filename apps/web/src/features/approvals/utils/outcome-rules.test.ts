import { describe, expect, it } from 'vitest';

import type { DecisionOutcome } from '../models/decision-outcome';
import { createApprovalRequest } from '../testing/approval-request';
import { isOutcomeUnknown, mapRecordToOutcome, settlesRequest } from './outcome-rules';

type OutcomeKind = DecisionOutcome['kind'];

/** Every kind once, so a new one doesn't compile until this table names it. */
const SETTLES: {
  readonly [Kind in OutcomeKind]: readonly [Extract<DecisionOutcome, { kind: Kind }>, boolean];
} = {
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

describe('settlesRequest', () => {
  it.each(Object.values(SETTLES))('of %o is %s', (outcome, expected) => {
    expect(settlesRequest(outcome)).toBe(expected);
  });
});

describe('isOutcomeUnknown', () => {
  it('is true only when the decision may have arrived without an answer', () => {
    const unknown = Object.values(SETTLES)
      .map(([outcome]) => outcome)
      .filter(isOutcomeUnknown);

    expect(unknown.map(({ kind }) => kind)).toEqual([
      'result_not_known',
      'server_error',
      'unexpected',
      'unreached',
    ]);
  });
});

describe('mapRecordToOutcome', () => {
  it('reads a request that still waits after a decision as refused by the server', () => {
    const { action } = createApprovalRequest({ action: { status: 'pending_approval' } });
    expect(mapRecordToOutcome(action)).toEqual({ kind: 'refused' });
  });

  it('keeps the reason of a denial', () => {
    const { action } = createApprovalRequest({
      action: { status: 'denied', denialReason: 'exceeds_refundable' },
    });
    expect(mapRecordToOutcome(action)).toEqual({ kind: 'denied', reason: 'exceeds_refundable' });
  });
});
