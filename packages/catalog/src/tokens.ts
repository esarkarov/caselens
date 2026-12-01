import { CurrencyCode, JsonPointer, MinorAmount } from '@caselens/contracts';
import { z } from 'zod';

export const text = (max: number) => z.string().min(1).max(max);

export const Tone = z.enum(['neutral', 'info', 'success', 'warning', 'danger']);
export type Tone = z.infer<typeof Tone>;

export const Gap = z.enum(['none', 'sm', 'md', 'lg']);
export type Gap = z.infer<typeof Gap>;

export const FieldKey = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);

export const StatePath = JsonPointer;

export const Href = z
  .string()
  .max(2048)
  .refine(
    (href) => (href.startsWith('/') && !href.startsWith('//')) || href.startsWith('https://'),
    { error: 'Expected a relative path or an https URL' },
  );

export const DisplayValue = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text: text(500) }),
  z.strictObject({ kind: z.literal('number'), value: z.number() }),
  z.strictObject({ kind: z.literal('money'), amountMinor: MinorAmount, currency: CurrencyCode }),
  z.strictObject({ kind: z.literal('date'), value: z.iso.date() }),
  z.strictObject({ kind: z.literal('datetime'), value: z.iso.datetime() }),
  z.strictObject({ kind: z.literal('link'), text: text(200), href: Href }),
]);
export type DisplayValue = z.infer<typeof DisplayValue>;

export const ColumnKind = z.enum(['text', 'number', 'money', 'date', 'datetime', 'badge']);
export type ColumnKind = z.infer<typeof ColumnKind>;
