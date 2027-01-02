import { describe, expect, it } from 'vitest';

import type { DecisionOutcome } from '../models/decision-outcome';
import { createApprovalRequest } from '../testing/approval-request';
import {
  describeDecision,
  describeResult,
  describeTypedReason,
  recordedOutcome,
  settlesRequest,
  toneOfDecision,
} from './explain-decision';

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

describe('a stored record', () => {
  const recordWith = (status: 'pending_approval' | 'expired' | 'executed' | 'denied') =>
    createApprovalRequest({ action: { status } }).action;

  it('that still waits after a decision means that the server refused the decision', () => {
    expect(recordedOutcome(recordWith('pending_approval'))).toEqual({ kind: 'refused' });
  });

  it.each([
    ['pending_approval', 'In progress. The result is not known yet.'],
    ['expired', 'Expired. Nobody decided it in time, and nothing ran.'],
    ['executed', 'Approved. The server ran the action.'],
    ['denied', 'Not done: the server denied this action.'],
  ] as const)('is described as a result when it is %s', (status, words) => {
    expect(describeResult(recordWith(status))).toBe(words);
  });
});

describe('a decision after an unexpected error', () => {
  const outcome = { kind: 'unexpected' } as const;

  it('names no cause and claims no result', () => {
    expect(describeDecision(outcome)).toBe(
      'Something went wrong, so the result is not known. Check the case before you try again.',
    );
    expect(describeTypedReason(outcome)).toBe(
      'It is not known whether your reason was saved. You can copy it.',
    );
    expect(toneOfDecision(outcome)).toBe('warning');
    expect(settlesRequest(outcome)).toBe(false);
  });
});

describe('the kind of message for a decision', () => {
  it.each(['result_not_known', 'server_error', 'unexpected', 'unreached'] as const)(
    'is a warning for %s: nobody knows whether it succeeded or failed',
    (kind) => {
      expect(toneOfDecision({ kind })).toBe('warning');
    },
  );

  it.each(['failed', 'refused', 'forbidden', 'expired', 'closed', 'gone'] as const)(
    'is an error for %s, which the server answered',
    (kind) => {
      expect(toneOfDecision({ kind })).toBe('problem');
    },
  );

  it('is a success only for an action that ran', () => {
    expect(toneOfDecision({ kind: 'executed' })).toBe('success');
    expect(toneOfDecision({ kind: 'executing' })).toBe('progress');
    expect(toneOfDecision({ kind: 'sending' })).toBe('sending');
    expect(toneOfDecision({ kind: 'rejected' })).toBe('progress');
  });

  it.each([
    ['approved', 'Casey Manager', 'Already decided: Casey Manager approved this request.'],
    ['rejected', 'Casey Manager', 'Already decided: Casey Manager rejected this request.'],
    ['approved', null, 'Already decided: this request was approved.'],
  ] as const)('is information that somebody else %s it (%s)', (decision, by, words) => {
    const outcome = { kind: 'already_decided', decision, by } as const;

    expect(toneOfDecision(outcome)).toBe('progress');
    expect(describeDecision(outcome)).toBe(`${words} Your decision changed nothing.`);
    expect(describeTypedReason(outcome)).toBe(
      'The reason you typed was not saved. You can copy it.',
    );
    expect(settlesRequest(outcome)).toBe(true);
  });
});
