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
    expect(toneOfDecision(outcome)).toBe('problem');
    expect(settlesRequest(outcome)).toBe(false);
  });
});
