import { afterEach, describe, expect, it, vi } from 'vitest';

import { orderDelay } from './order-delay';

const numbers = (promisedBy: string, deliveredAt: string | null) => {
  const delay = orderDelay(promisedBy, deliveredAt);
  return delay && [delay.calendarDaysLate, delay.weekdaysLate];
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('how late an order was', () => {
  it('is 10 calendar days and 6 weekdays for HG-1001, with the weekdays by date', () => {
    expect(orderDelay('2026-11-20', '2026-11-30')).toEqual({
      calendarDaysLate: 10,
      weekdaysLate: 6,
      weekdaysAfterPromise: [
        '2026-11-23',
        '2026-11-24',
        '2026-11-25',
        '2026-11-26',
        '2026-11-27',
        '2026-11-30',
      ],
    });
  });

  it.each([
    ['promised on a Friday', '2026-11-20', '2026-11-24', 4, 2],
    ['promised on a Saturday', '2026-11-21', '2026-11-24', 3, 2],
    ['promised on a Sunday', '2026-11-22', '2026-11-24', 2, 2],
    ['delivered on a Saturday', '2026-11-19', '2026-11-21', 2, 1],
    ['delivered on a Sunday', '2026-11-19', '2026-11-22', 3, 1],
    ['over the end of a month', '2026-09-29', '2026-10-02', 3, 3],
    ['over the end of a year', '2026-12-30', '2027-01-04', 5, 3],
    ['over 29 February', '2028-02-28', '2028-03-01', 2, 2],
    ['over the end of summer time in Europe', '2026-10-23', '2026-10-27', 4, 2],
  ])('counts right when %s', (_case, promised, delivered, calendar, weekdays) => {
    expect(numbers(promised, delivered)).toEqual([calendar, weekdays]);
    expect(orderDelay(promised, delivered)?.weekdaysAfterPromise).toHaveLength(weekdays);
  });

  it('has 0 weekdays, a real value, for a promise on Friday and a delivery on Saturday', () => {
    expect(orderDelay('2026-11-20', '2026-11-21')).toEqual({
      calendarDaysLate: 1,
      weekdaysLate: 0,
      weekdaysAfterPromise: [],
    });
  });

  it.each([
    ['delivered on the promised day', '2026-11-20', '2026-11-20'],
    ['delivered late on the promised day', '2026-11-20', '2026-11-20T23:59:59.999Z'],
    ['delivered early', '2026-11-20', '2026-11-18'],
    ['not delivered', '2026-11-20', null],
    ['promised on a day that does not exist', '2026-02-30', '2026-11-20'],
    ['delivered on a day that does not exist', '2026-11-20', '2026-11-31'],
    ['promised in words', 'next Friday', '2026-11-30'],
    ['promised at a time without its zone', '2026-11-20T10:00:00', '2026-11-30'],
    ['delivered on an empty date', '2026-11-20', ''],
  ])('is absent when it was %s', (_case, promised, delivered) => {
    expect(orderDelay(promised, delivered)).toBeNull();
  });

  it.each(['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles'])(
    'takes the UTC date of a time, with the process in %s',
    (zone) => {
      vi.stubEnv('TZ', zone);
      expect(numbers('2026-11-20', '2026-11-23T23:59:59.999Z')).toEqual([3, 1]);
      expect(numbers('2026-11-20', '2026-11-24T00:00:00Z')).toEqual([4, 2]);
      expect(numbers('2026-11-20T23:59:59Z', '2026-11-24')).toEqual([4, 2]);
      expect(numbers('2026-11-21T00:00:00Z', '2026-11-24')).toEqual([3, 2]);
      expect(numbers('2026-11-20', '2026-11-24T01:00:00+02:00')).toEqual([3, 1]);
    },
  );

  it('lists no days for a delay of more than 260 weekdays, and still counts them', () => {
    const longest = orderDelay('2025-01-03', '2026-01-02');
    expect(longest).toMatchObject({ calendarDaysLate: 364, weekdaysLate: 260 });
    expect(longest?.weekdaysAfterPromise).toHaveLength(260);
    expect(orderDelay('2025-01-03', '2026-01-05')).toEqual({
      calendarDaysLate: 367,
      weekdaysLate: 261,
    });
  });
});
