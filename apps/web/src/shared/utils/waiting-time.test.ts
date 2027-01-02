import { describe, expect, it } from 'vitest';

import { describeWaitingTime } from './waiting-time';

describe('describeWaitingTime', () => {
  it.each([
    [1, 'in 1 second'],
    [59, 'in 59 seconds'],
    [60, 'in 1 minute'],
    [61, 'in 2 minutes'],
    [null, 'in a moment'],
    [0, 'in a moment'],
  ])('puts %s seconds into words: %s', (seconds, words) => {
    expect(describeWaitingTime(seconds)).toBe(words);
  });
});
