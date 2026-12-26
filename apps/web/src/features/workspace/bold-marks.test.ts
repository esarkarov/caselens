import { describe, expect, it } from 'vitest';

import { withoutBoldMarks } from './bold-marks';

describe('bold marks in the words of the agent', () => {
  it.each([
    ['**Refund** the **shipping fee**.', 'Refund the shipping fee.'],
    ['**Late:** ten days', 'Late: ten days'],
    ['One **pair\n**Next** line', 'One **pair\nNext line'],
    ['**a * b**', 'a * b'],
  ])('are left out in pairs: %j', (text, shown) => {
    expect(withoutBoldMarks(text)).toBe(shown);
  });

  it.each(['5 * 3', '*one*', 'An **unpaired mark', '2 ** 3 ** 2', '****', 'plain'])(
    'stay as they are: %j',
    (text) => {
      expect(withoutBoldMarks(text)).toBe(text);
    },
  );
});
