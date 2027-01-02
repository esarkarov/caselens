import { describe, expect, it } from 'vitest';

import { pastRequestsText, waitingText } from './queue-words';

const MORE = 'Only the oldest are listed; the next ones follow as these are decided.';

describe('waitingText', () => {
  it.each([
    [0, 'No request is waiting for a decision.'],
    [1, '1 request is waiting for a decision.'],
    [2, '2 requests are waiting for a decision.'],
  ])('counts %i, and says when only a part is listed', (count, text) => {
    expect(waitingText(count, true)).toBe(text);
    expect(waitingText(count, false)).toBe(`${text} ${MORE}`);
  });
});

describe('pastRequestsText', () => {
  it.each([
    [1, '1 request.'],
    [2, '2 requests, the oldest first.'],
  ])('counts %i, and says when only a part is listed', (count, text) => {
    expect(pastRequestsText(count, true)).toBe(text);
    expect(pastRequestsText(count, false)).toBe(`${text} Only the oldest are listed.`);
  });
});
