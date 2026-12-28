import { UsageQuery } from '@caselens/contracts';

const DAY_MS = 86_400_000;
const DEFAULT_DAYS = 7;

/** What the person chooses: two UTC days, both included. */
export interface DayRange {
  readonly from: string;
  readonly through: string;
}

const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text));

export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);

export const utcDay = (now: Date): string => now.toISOString().slice(0, 10);

/** The last seven UTC days, today included. */
export const defaultRange = (now: Date): DayRange => {
  const today = utcDay(now);
  return { from: addDays(today, 1 - DEFAULT_DAYS), through: today };
};

export type RangeCheck =
  | { readonly ok: true; readonly query: UsageQuery }
  | { readonly ok: false; readonly problem: string };

/** The API's `to` is the day after the last one the person includes. */
export function toUsageQuery({ from, through }: DayRange): RangeCheck {
  if (!isDay(from) || !isDay(through)) return { ok: false, problem: 'Enter both days.' };
  if (through < from) {
    return { ok: false, problem: 'The last day must be the first day or later.' };
  }
  const parsed = UsageQuery.safeParse({ from, to: addDays(through, 1) });
  return parsed.success
    ? { ok: true, query: parsed.data }
    : { ok: false, problem: 'Choose at most 92 days.' };
}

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
