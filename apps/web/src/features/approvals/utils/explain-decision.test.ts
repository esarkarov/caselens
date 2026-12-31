import { describe, expect, it } from 'vitest';

import {
  describeDecision,
  describeTypedReason,
  settlesRequest,
  toneOfDecision,
} from './explain-decision';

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
