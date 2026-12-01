import { CURRENCY_MINOR_DIGITS, Money, type JsonValue } from '@caselens/contracts';

const LOCALE = 'en-US';
const TIME_ZONE = 'UTC';

const numberFormat = new Intl.NumberFormat(LOCALE);
const dateFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeZone: TIME_ZONE });
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: TIME_ZONE,
});

export function formatMoney(money: Money): string {
  const scale = 10 ** CURRENCY_MINOR_DIGITS;
  const whole = Math.trunc(money.amountMinor / scale);
  const fraction = String(money.amountMinor % scale).padStart(CURRENCY_MINOR_DIGITS, '0');
  return new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency: money.currency,
    minimumFractionDigits: CURRENCY_MINOR_DIGITS,
    maximumFractionDigits: CURRENCY_MINOR_DIGITS,
  }).format(`${String(whole)}.${fraction}` as Intl.StringNumericLiteral);
}

export const formatNumber = (value: number): string => numberFormat.format(value);

export function formatDate(value: string): string | null {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date);
}

export function formatDateTime(value: string): string | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : `${dateTimeFormat.format(date)} ${TIME_ZONE}`;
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
