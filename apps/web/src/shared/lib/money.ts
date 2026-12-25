import { CURRENCY_MINOR_DIGITS, type CurrencyCode } from '@caselens/contracts';

/** "50.00 USD", as the server writes amounts in its summaries; "50.00" without a known currency. */
export function formatMinor(amountMinor: number, currency: CurrencyCode | null): string {
  const amount = (amountMinor / 10 ** CURRENCY_MINOR_DIGITS).toFixed(CURRENCY_MINOR_DIGITS);
  return currency === null ? amount : `${amount} ${currency}`;
}
