import { describe, expect, it } from 'vitest';

import { addDays, dayRangeOf, defaultRange, toUsageQuery } from './usage-range';

describe('toUsageQuery', () => {
  it('sends the day after the last included day as the exclusive end', () => {
    expect(toUsageQuery({ from: '2026-12-01', through: '2026-12-07' })).toEqual({
      ok: true,
      query: { from: '2026-12-01', to: '2026-12-08' },
    });
  });

  it('turns one day into a range of one day, also at the end of a month and a year', () => {
    expect(toUsageQuery({ from: '2026-12-31', through: '2026-12-31' })).toEqual({
      ok: true,
      query: { from: '2026-12-31', to: '2027-01-01' },
    });
    expect(toUsageQuery({ from: '2028-02-29', through: '2028-02-29' })).toEqual({
      ok: true,
      query: { from: '2028-02-29', to: '2028-03-01' },
    });
  });

  it('accepts 92 included days and refuses 93', () => {
    expect(toUsageQuery({ from: '2026-09-01', through: '2026-12-01' })).toMatchObject({
      ok: true,
    });
    expect(toUsageQuery({ from: '2026-09-01', through: '2026-12-02' })).toEqual({
      ok: false,
      problem: 'Choose at most 92 days.',
    });
  });

  it.each([
    [
      'a last day before the first',
      { from: '2026-12-02', through: '2026-12-01' },
      'The last day must be the first day or later.',
    ],
    ['an empty day', { from: '', through: '2026-12-01' }, 'Enter both days.'],
    ['a day that is not a date', { from: '2026-13-01', through: '2026-12-01' }, 'Enter both days.'],
  ])('refuses %s', (_label, range, problem) => {
    expect(toUsageQuery(range)).toEqual({ ok: false, problem });
  });
});

describe('dayRangeOf and defaultRange', () => {
  it('shows the last included day of a query', () => {
    expect(dayRangeOf({ from: '2026-12-01', to: '2026-12-08' })).toEqual({
      from: '2026-12-01',
      through: '2026-12-07',
    });
  });

  it('starts with the last seven UTC days, today included, whatever the local hour', () => {
    expect(defaultRange(new Date('2026-12-17T23:59:59.999Z'))).toEqual({
      from: '2026-12-11',
      through: '2026-12-17',
    });
    expect(defaultRange(new Date('2026-12-18T00:00:00.000Z'))).toEqual({
      from: '2026-12-12',
      through: '2026-12-18',
    });
  });

  it('adds and removes days across a change of year', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });
});
