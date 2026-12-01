import { z } from 'zod';

export const CURRENCIES = ['USD', 'EUR', 'GBP'] as const;
export const CURRENCY_MINOR_DIGITS = 2;

export const CurrencyCode = z.enum(CURRENCIES);
export type CurrencyCode = z.infer<typeof CurrencyCode>;

export const MinorAmount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export type MinorAmount = z.infer<typeof MinorAmount>;

export const Money = z.strictObject({
  amountMinor: MinorAmount,
  currency: CurrencyCode,
});
export type Money = z.infer<typeof Money>;
