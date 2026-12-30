import type { UsageQuery } from '@caselens/contracts';

import type { DayRange } from '../schemas/day-range';
import { DAY_MS, addDays, utcDay } from './utc-day';

const DEFAULT_DAYS = 7;

/** The last seven UTC days, today included. */
export const defaultRange = (now: Date): DayRange => {
  const today = utcDay(now);
  return { from: addDays(today, 1 - DEFAULT_DAYS), through: today };
};

/** Every day of a range, oldest first. */
export function daysIn({ from, through }: DayRange): readonly string[] {
  const count = (Date.parse(through) - Date.parse(from)) / DAY_MS + 1;
  return Array.from({ length: count }, (_, index) => addDays(from, index));
}

/** The days the person chose, from a query the API accepted. */
export const dayRangeOf = ({ from, to }: UsageQuery): DayRange => ({
  from,
  through: addDays(to, -1),
});
