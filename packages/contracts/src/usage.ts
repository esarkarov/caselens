import { z } from 'zod';

import { UserId } from './ids';

const USAGE_RANGE_DAYS_MAX = 92;
const USAGE_ROWS_MAX = 5_000;
const DAY_MS = 86_400_000;

/** A calendar day in UTC, `YYYY-MM-DD`. */
const UsageDay = z.iso.date();

const dayStart = (day: string) => Date.parse(`${day}T00:00:00.000Z`);

/** `from` is inclusive and `to` exclusive, both UTC days. */
export const UsageQuery = z.strictObject({ from: UsageDay, to: UsageDay }).check((ctx) => {
  const days = (dayStart(ctx.value.to) - dayStart(ctx.value.from)) / DAY_MS;
  if (days < 1) {
    ctx.issues.push({
      code: 'custom',
      input: ctx.value.to,
      path: ['to'],
      message: '`to` must be after `from`',
    });
  } else if (days > USAGE_RANGE_DAYS_MAX) {
    ctx.issues.push({
      code: 'custom',
      input: ctx.value.to,
      path: ['to'],
      message: `The range may cover at most ${String(USAGE_RANGE_DAYS_MAX)} days`,
    });
  }
});
export type UsageQuery = z.infer<typeof UsageQuery>;

const Count = z.number().int().min(0);

const UsageSums = {
  runs: Count,
  inputTokens: Count,
  outputTokens: Count,
  /** `null` when any run it covers has no recorded cost. */
  costMicros: Count.nullable(),
  /** Absent from a server that does not count them. */
  runsWithoutCost: Count.optional(),
  /** Runs that surely called no model and cost nothing; absent from a server that does not count them. */
  testRuns: Count.optional(),
};

/** One member's runs started on one UTC day. */
export const UsageRow = z.strictObject({
  userId: UserId,
  name: z.string().max(200),
  day: UsageDay,
  ...UsageSums,
  runs: Count.min(1),
});
export type UsageRow = z.infer<typeof UsageRow>;

export const UsageResponse = z.strictObject({
  rows: z.array(UsageRow).max(USAGE_ROWS_MAX),
  /** Every row of the range, summed by the server. */
  totals: z.strictObject(UsageSums),
});
export type UsageResponse = z.infer<typeof UsageResponse>;
