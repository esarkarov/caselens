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

const count = (value: number) => value.toLocaleString('en');

/** Such as "2 of 14 runs". */
const share = (part: number, runs: number) =>
  `${count(part)} of ${count(runs)} ${runs === 1 ? 'run' : 'runs'}`;

/** No run may have cost anything or have an unknown cost, or the words would hide it. */
const onlyTestRuns = ({ runs, costMicros, testRuns }: UsageSums): boolean =>
  runs > 0 && testRuns === runs && costMicros === 0;

export interface SummaryCost {
  readonly amount: string;
  /** The rest of the same sentence. */
  readonly detail: string | null;
}

export function summaryCost(sums: UsageSums): SummaryCost {
  const { runs, costMicros, runsWithoutCost } = sums;
  if (costMicros === null && runsWithoutCost !== undefined) {
    const have = runsWithoutCost === 1 ? 'has' : 'have';
    return {
      amount: `${NOT_COMPLETE}:`,
      detail: `${share(runsWithoutCost, runs)} ${have} no recorded cost`,
    };
  }
  const detail = onlyTestRuns(sums)
    ? `(test ${runs === 1 ? 'run' : 'runs'}, no model was called)`
    : null;
  return { amount: costWords(costMicros), detail };
}

/** The same in short, for a row of the table. */
export function rowCost(sums: UsageSums): string {
  const { runs, costMicros, runsWithoutCost } = sums;
  const words = costWords(costMicros);
  if (costMicros === null && runsWithoutCost !== undefined) {
    return `${words} (${count(runsWithoutCost)} of ${count(runs)})`;
  }
  return onlyTestRuns(sums) ? `${words} (test)` : words;
}

/** How many runs were test runs, where the cost itself does not say that all of them were. */
export function testRunWords(sums: UsageSums): string | null {
  const { runs, costMicros, testRuns = 0 } = sums;
  if (testRuns === 0 || onlyTestRuns(sums)) return null;
  const one = testRuns === 1;
  const were = `${share(testRuns, runs)} ${one ? 'was a test run' : 'were test runs'}.`;
  return costMicros === null
    ? were
    : `${were} ${one ? 'It' : 'They'} called no model and cost nothing.`;
}

/** A sum with a part that the server did not count is not known either. */
const addCounts = (sum: number | undefined, next: number | undefined): number | undefined =>
  sum === undefined || next === undefined ? undefined : sum + next;

const NO_RUNS: UsageSums = {
  runs: 0,
  inputTokens: 0,
  outputTokens: 0,
  costMicros: 0,
  runsWithoutCost: 0,
  testRuns: 0,
};

/**
 * The sums of each day with a run, in the order of the rows. They are exact: the server refuses a
 * range whose totals a JSON number would round, and no day is larger than the total.
 */
export function usageByDay(rows: readonly UsageRow[]): readonly UsageDay[] {
  const days = new Map<string, UsageDay>();
  for (const row of rows) {
    const { day, runs, inputTokens, outputTokens, costMicros } = row;
    const sums = days.get(day) ?? NO_RUNS;
    days.set(day, {
      day,
      runs: sums.runs + runs,
      inputTokens: sums.inputTokens + inputTokens,
      outputTokens: sums.outputTokens + outputTokens,
      costMicros:
        costMicros === null || sums.costMicros === null ? null : sums.costMicros + costMicros,
      runsWithoutCost: addCounts(sums.runsWithoutCost, row.runsWithoutCost),
      testRuns: addCounts(sums.testRuns, row.testRuns),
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
