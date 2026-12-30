import { z } from 'zod';

import type { AuditFilter } from '../models/audit-filter';

export type FormFilter = Pick<AuditFilter, 'type' | 'from' | 'to'>;

/** A `datetime-local` value, empty for no limit. The browser also offers years above 9999. */
const UtcTime = z.union([
  z.literal(''),
  z.iso.datetime({ local: true, error: 'Enter a date up to the year 9999.' }),
]);

/** The page shows every time in UTC, so a `datetime-local` value is read as UTC too. */
const toInstant = (utc: string) => new Date(`${utc}Z`).toISOString();

/** What the form holds, empty for no filter. It gives the filters that the address holds. */
export const FilterFields = z
  .strictObject({ type: z.string(), from: UtcTime, to: UtcTime })
  .transform(({ type, from, to }): FormFilter => ({
    ...(type === '' ? {} : { type }),
    ...(from === '' ? {} : { from: toInstant(from) }),
    ...(to === '' ? {} : { to: toInstant(to) }),
  }));

export type FilterValues = z.input<typeof FilterFields>;
