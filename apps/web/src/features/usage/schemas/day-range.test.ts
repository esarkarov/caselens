import { describe, expect, it } from 'vitest';

import { UsageRange } from './day-range';

const ENTER_BOTH = 'Enter both days.';

/** The query, or each problem with its field. */
function check(range: unknown) {
  const checked = UsageRange.safeParse(range);
  return checked.success
    ? checked.data
    : checked.error.issues.map(({ path, message }) => [path.join('.'), message]);
}

describe('UsageRange', () => {
  it('sends the day after the last included day as the exclusive end', () => {
    expect(check({ from: '2026-12-01', through: '2026-12-07' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-08',
    });
  });

  it('turns one day into a range of one day, also at the end of a month and a year', () => {
    expect(check({ from: '2026-12-31', through: '2026-12-31' })).toEqual({
      from: '2026-12-31',
      to: '2027-01-01',
    });
    expect(check({ from: '2028-02-29', through: '2028-02-29' })).toEqual({
      from: '2028-02-29',
      to: '2028-03-01',
    });
  });

  it('accepts 92 included days and refuses 93', () => {
    expect(check({ from: '2026-09-01', through: '2026-12-01' })).toEqual({
      from: '2026-09-01',
      to: '2026-12-02',
    });
    expect(check({ from: '2026-09-01', through: '2026-12-02' })).toEqual([
      ['through', 'Choose at most 92 days.'],
    ]);
  });

  it.each([
    [
      'a last day before the first',
      { from: '2026-12-02', through: '2026-12-01' },
      [['through', 'The last day must be the first day or later.']],
    ],
    ['an empty day', { from: '', through: '2026-12-01' }, [['from', ENTER_BOTH]]],
    [
      'a day that is not a date',
      { from: '2026-13-01', through: '2026-12-01' },
      [['from', ENTER_BOTH]],
    ],
    ['an empty last day', { from: '2026-12-01', through: '' }, [['through', ENTER_BOTH]]],
    [
      'two empty days',
      { from: '', through: '' },
      [
        ['from', ENTER_BOTH],
        ['through', ENTER_BOTH],
      ],
    ],
    [
      'a last day without a next day of four digits',
      { from: '9999-12-31', through: '9999-12-31' },
      [['through', 'Choose at most 92 days.']],
    ],
  ])('refuses %s', (_label, range, problems) => {
    expect(check(range)).toEqual(problems);
  });
});
