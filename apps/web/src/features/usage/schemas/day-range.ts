import { UsageQuery } from '@caselens/contracts';
import { z } from 'zod';

import { addDays } from '../utils/utc-day';

const Day = z.iso.date('Enter both days.');

/** Two UTC days, both included. It gives the API's query, whose `to` is the day after the last. */
export const UsageRange = z
  .strictObject({ from: Day, through: Day })
  .transform(({ from, through }, ctx): UsageQuery => {
    const refuse = (message: string) => {
      ctx.issues.push({ code: 'custom', input: through, path: ['through'], message });
      return z.NEVER;
    };
    if (through < from) return refuse('The last day must be the first day or later.');
    const query = UsageQuery.safeParse({ from, to: addDays(through, 1) });
    return query.success ? query.data : refuse('Choose at most 92 days.');
  });

/** What the person chooses. */
export type DayRange = z.input<typeof UsageRange>;
