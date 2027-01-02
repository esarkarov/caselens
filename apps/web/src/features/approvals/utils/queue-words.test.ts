import { describe, expect, it } from 'vitest';

import { describePastRequests, describeWaitingRequests } from './queue-words';

const MORE = 'Only the oldest are listed; the next ones follow as these are decided.';

describe('describeWaitingRequests', () => {
  it.each([
    [0, 'No request is waiting for a decision.'],
    [1, '1 request is waiting for a decision.'],
    [2, '2 requests are waiting for a decision.'],
  ])('counts %i, and says when only a part is listed', (count, text) => {
    expect(describeWaitingRequests(count, true)).toBe(text);
    expect(describeWaitingRequests(count, false)).toBe(`${text} ${MORE}`);
  });
});

describe('describePastRequests', () => {
  it.each([
    [1, '1 request.'],
    [2, '2 requests, the oldest first.'],
  ])('counts %i, and says when only a part is listed', (count, text) => {
    expect(describePastRequests(count, true)).toBe(text);
    expect(describePastRequests(count, false)).toBe(`${text} Only the oldest are listed.`);
  });
});
