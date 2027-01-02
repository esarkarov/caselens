import { describe, expect, it } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { toneOfDecision } from './decision-message';
import { settlesRequest } from './outcome-rules';
import { describeDecision, describeResult, describeTypedReason } from './outcome-words';

describe('a stored record', () => {
  const recordWith = (status: 'pending_approval' | 'expired' | 'executed' | 'denied') =>
    createApprovalRequest({ action: { status } }).action;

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

describe('a decision that came too late', () => {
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
