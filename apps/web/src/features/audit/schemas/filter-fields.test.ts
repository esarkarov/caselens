import { describe, expect, it } from 'vitest';

import { FilterFields } from './filter-fields';

const EMPTY = { type: '', from: '', to: '' };
const UP_TO_9999 = 'Enter a date up to the year 9999.';

describe('FilterFields', () => {
  it('leaves out every empty field', () => {
    expect(FilterFields.parse(EMPTY)).toEqual({});
  });

  it.each([
    ['2026-12-14T08:00', '2026-12-14T08:00:00.000Z'],
    ['2026-12-14T08:00:30', '2026-12-14T08:00:30.000Z'],
    ['0001-01-01T00:00', '0001-01-01T00:00:00.000Z'],
    ['9999-12-31T23:59', '9999-12-31T23:59:00.000Z'],
  ])('reads %s as UTC', (typed, instant) => {
    expect(FilterFields.parse({ type: 'action.executed', from: typed, to: typed })).toEqual({
      type: 'action.executed',
      from: instant,
      to: instant,
    });
  });

  it.each(['10000-01-01T00:00', '275760-09-13T00:00', '2026-02-30T08:00', 'yesterday'])(
    'refuses %s in both fields',
    (typed) => {
      const checked = FilterFields.safeParse({ ...EMPTY, from: typed, to: typed });

      expect(checked.error?.issues.map(({ path, message }) => [path, message])).toEqual([
        [['from'], UP_TO_9999],
        [['to'], UP_TO_9999],
      ]);
    },
  );
});
