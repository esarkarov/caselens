import { CURRENCY_MINOR_DIGITS, Money, type JsonValue } from '@caselens/contracts';

const DATE_PARTS: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
};

const numberFormat = new Intl.NumberFormat('en-US');
const dateFormat = new Intl.DateTimeFormat('en-GB', DATE_PARTS);
const dayMonthFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const weekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const longDateFormat = new Intl.DateTimeFormat('en-GB', { ...DATE_PARTS, month: 'long' });
const longDayMonthFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  ...DATE_PARTS,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "6.00 USD", as the web and the server write amounts. */
export function formatMoney(money: Money): string {
  const scale = 10 ** CURRENCY_MINOR_DIGITS;
  const whole = Math.trunc(money.amountMinor / scale);
  const fraction = String(money.amountMinor % scale).padStart(CURRENCY_MINOR_DIGITS, '0');
  return `${String(whole)}.${fraction} ${money.currency}`;
}

export const formatNumber = (value: number): string => numberFormat.format(value);

const ISO_TIME = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

/**
 * Milliseconds, only for a value that names one moment without guessing. `Date` alone would read
 * "8" as a year and move 30 February into March.
 */
export function momentOf(value: string): number | null {
  const day = ISO_TIME.exec(value)?.[1];
  if (day === undefined) return null;
  const midnight = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(midnight.getTime()) || !midnight.toISOString().startsWith(day)) return null;
  const moment = Date.parse(value);
  return Number.isNaN(moment) ? null : moment;
}

/** "20 Nov 2026", the UTC day, or `null` when the value names no moment. */
export function formatDate(value: string): string | null {
  const moment = momentOf(value);
  return moment === null ? null : dateFormat.format(moment);
}

/** The UTC day of a moment as an ISO date, or `null` when the value names no moment. */
export function utcDay(value: JsonValue | undefined): string | null {
  const moment = typeof value === 'string' ? momentOf(value) : null;
  return moment === null ? null : new Date(moment).toISOString().slice(0, 10);
}

/** For an ISO date: "20 Nov", "Fri" or "20 November 2026". */
export const formatDayMonth = (day: string): string => dayMonthFormat.format(new Date(day));
export const formatWeekday = (day: string): string => weekdayFormat.format(new Date(day));
export const formatLongDate = (day: string): string => longDateFormat.format(new Date(day));

/** "23 November to 10 December 2026"; both years when they differ. */
export function formatLongRange(from: string, to: string): string {
  const start =
    from.slice(0, 4) === to.slice(0, 4)
      ? longDayMonthFormat.format(new Date(from))
      : formatLongDate(from);
  return `${start} to ${formatLongDate(to)}`;
}

/** "13 Nov 2026, 08:10 UTC", or `null` when the value names no moment. */
export function formatDateTime(value: string): string | null {
  const moment = momentOf(value);
  return moment === null ? null : `${dateTimeFormat.format(moment)} UTC`;
}

export type CellKind = 'text' | 'number' | 'money' | 'date' | 'datetime' | 'badge';

export function formatCell(kind: CellKind, value: JsonValue | undefined): string {
  if (value === undefined || value === null) return '—';
  switch (kind) {
    case 'number':
      return typeof value === 'number' ? formatNumber(value) : '—';
    case 'money': {
      const money = Money.safeParse(value);
      return money.success ? formatMoney(money.data) : '—';
    }
    case 'date':
      return typeof value === 'string' ? (formatDate(value) ?? value) : '—';
    case 'datetime':
      return typeof value === 'string' ? (formatDateTime(value) ?? value) : '—';
    case 'text':
    case 'badge':
      return typeof value === 'object' ? '—' : String(value);
  }
}
