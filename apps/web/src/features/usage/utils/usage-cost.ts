import type { UsageResponse, UsageRow } from '@caselens/contracts';

/** One US cent in the micro-units the server counts: its model prices are in US dollars (ADR 0014). */
const CENT = 10_000;

export const NOT_COMPLETE = 'Not complete';

type UsageSums = UsageResponse['totals'];

export interface UsageDay extends UsageSums {
  readonly day: string;
}

/** Two decimals, from the integer. Never add the results: add the integers. */
export function costAmount(micros: number): string {
  const cents = (BigInt(micros) + BigInt(CENT / 2)) / BigInt(CENT);
  return `${(cents / 100n).toLocaleString('en')}.${String(cents % 100n).padStart(2, '0')}`;
}

export function costWords(micros: number | null): string {
  if (micros === null) return NOT_COMPLETE;
  if (micros > 0 && micros < CENT) return `less than ${costAmount(CENT)} USD`;
  return `${costAmount(micros)} USD`;
}

/**
 * The sums of each day with a run, in the order of the rows. They are exact: the server refuses a
 * range whose totals a JSON number would round, and no day is larger than the total.
 */
export function usageByDay(rows: readonly UsageRow[]): readonly UsageDay[] {
  const days = new Map<string, UsageDay>();
  for (const { day, runs, inputTokens, outputTokens, costMicros } of rows) {
    const sums = days.get(day);
    days.set(day, {
      day,
      runs: (sums?.runs ?? 0) + runs,
      inputTokens: (sums?.inputTokens ?? 0) + inputTokens,
      outputTokens: (sums?.outputTokens ?? 0) + outputTokens,
      costMicros:
        costMicros === null || sums?.costMicros === null
          ? null
          : (sums?.costMicros ?? 0) + costMicros,
    });
  }
  return [...days.values()];
}

export interface CostScale {
  readonly top: number;
  /** From zero to the top, each a whole number of cents. */
  readonly ticks: readonly number[];
}

/** An axis that ends at the first 1, 2 or 5 times a power of ten that holds the highest cost. */
export function costScale(maxMicros: number): CostScale {
  let step = CENT;
  while (step * 10 < maxMicros) step *= 10;
  const top = [1, 2, 5, 10].map((times) => times * step).find((end) => end >= maxMicros);
  if (top === undefined) throw new Error('The scale does not reach the highest cost');
  const middle = top / 2;
  return { top, ticks: middle % CENT === 0 ? [0, middle, top] : [0, top] };
}
