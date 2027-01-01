import type { UsageRow } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import {
  costAmount,
  costScale,
  costWords,
  rowCost,
  summaryCost,
  testRunWords,
  usageByDay,
} from './usage-cost';

const rowOf = (
  day: string,
  costMicros: number | null,
  patch: Partial<UsageRow> = {},
): UsageRow => ({
  userId: globalThis.crypto.randomUUID(),
  name: 'Avery Tier1',
  day,
  runs: 1,
  inputTokens: 10,
  outputTokens: 5,
  costMicros,
  ...patch,
});

describe('costWords', () => {
  it.each([
    [0, '0.00 USD'],
    [1, 'less than 0.01 USD'],
    [9_999, 'less than 0.01 USD'],
    [10_000, '0.01 USD'],
    [14_999, '0.01 USD'],
    [15_000, '0.02 USD'],
    [128_052, '0.13 USD'],
    [1_000_000, '1.00 USD'],
    [1_234_567_890, '1,234.57 USD'],
    [9_007_199_254_740_991, '9,007,199,254.74 USD'],
    [null, 'Not complete'],
  ])('writes %s micro-units as %s', (micros, words) => {
    expect(costWords(micros)).toBe(words);
  });
});

describe('the cost of several runs', () => {
  const sums = { runs: 14, inputTokens: 1, outputTokens: 1, costMicros: 860_000 };
  const costed = { ...sums, runsWithoutCost: 0, testRuns: 0 };

  it.each([
    [
      'only test runs',
      { ...costed, costMicros: 0, testRuns: 14 },
      '0.00 USD (test runs, no model was called)',
      '0.00 USD (test)',
      null,
    ],
    [
      'one test run',
      { ...costed, runs: 1, costMicros: 0, testRuns: 1 },
      '0.00 USD (test run, no model was called)',
      '0.00 USD (test)',
      null,
    ],
    ['only real runs', costed, '0.86 USD', '0.86 USD', null],
    ['real runs that cost nothing', { ...costed, costMicros: 0 }, '0.00 USD', '0.00 USD', null],
    [
      'test and real runs',
      { ...costed, testRuns: 3 },
      '0.86 USD',
      '0.86 USD',
      '3 of 14 runs were test runs. They called no model and cost nothing.',
    ],
    [
      'one test run among others',
      { ...costed, costMicros: 0, testRuns: 1 },
      '0.00 USD',
      '0.00 USD',
      '1 of 14 runs was a test run. It called no model and cost nothing.',
    ],
    [
      'runs without a cost',
      { ...costed, costMicros: null, runsWithoutCost: 2 },
      'Not complete: 2 of 14 runs have no recorded cost',
      'Not complete (2 of 14)',
      null,
    ],
    [
      'one run without a cost',
      { ...costed, costMicros: null, runsWithoutCost: 1 },
      'Not complete: 1 of 14 runs has no recorded cost',
      'Not complete (1 of 14)',
      null,
    ],
    [
      'a single run without a cost',
      { ...costed, runs: 1, costMicros: null, runsWithoutCost: 1 },
      'Not complete: 1 of 1 run has no recorded cost',
      'Not complete (1 of 1)',
      null,
    ],
    [
      'all mixed',
      { ...costed, costMicros: null, runsWithoutCost: 2, testRuns: 3 },
      'Not complete: 2 of 14 runs have no recorded cost',
      'Not complete (2 of 14)',
      '3 of 14 runs were test runs.',
    ],
    [
      'test runs, one without a cost',
      { ...costed, runs: 1_400, costMicros: null, runsWithoutCost: 1, testRuns: 1_400 },
      'Not complete: 1 of 1,400 runs has no recorded cost',
      'Not complete (1 of 1,400)',
      '1,400 of 1,400 runs were test runs.',
    ],
    ['no runs', { ...costed, runs: 0, costMicros: 0 }, '0.00 USD', '0.00 USD', null],
    ['an answer without the counts', sums, '0.86 USD', '0.86 USD', null],
    [
      'an answer without the counts and a cost',
      { ...sums, costMicros: null },
      'Not complete',
      'Not complete',
      null,
    ],
    [
      'an answer without the counts, of zero',
      { ...sums, costMicros: 0 },
      '0.00 USD',
      '0.00 USD',
      null,
    ],
  ])('is written for %s', (_name, of, summary, row, testRuns) => {
    const { amount, detail } = summaryCost(of);
    expect(detail === null ? amount : `${amount} ${detail}`).toBe(summary);
    expect(rowCost(of)).toBe(row);
    expect(testRunWords(of)).toBe(testRuns);
  });
});

describe('usageByDay', () => {
  it('adds the counts of a day, and knows none if one row lacks it', () => {
    const counts = { runsWithoutCost: 1, testRuns: 2 };
    const [known] = usageByDay([
      rowOf('2026-12-15', null, { runs: 3, ...counts }),
      rowOf('2026-12-15', null, { runs: 3, ...counts }),
    ]);
    expect(known).toMatchObject({ runs: 6, runsWithoutCost: 2, testRuns: 4 });

    for (const rows of [
      [rowOf('2026-12-15', 0), rowOf('2026-12-15', 0, counts)],
      [rowOf('2026-12-15', 0, counts), rowOf('2026-12-15', 0)],
    ]) {
      const [unknown] = usageByDay(rows);
      expect(unknown?.testRuns).toBeUndefined();
      expect(unknown?.runsWithoutCost).toBeUndefined();
    }
  });

  it('adds the integers of a day, never their two decimals', () => {
    const rows = Array.from({ length: 40 }, () => rowOf('2026-12-15', 4_000));
    const [day] = usageByDay(rows);

    expect(day?.costMicros).toBe(160_000);
    expect(costWords(day?.costMicros ?? null)).toBe('0.16 USD');
  });

  it('does not know the cost of a day with a run that has none', () => {
    expect(
      usageByDay([rowOf('2026-12-15', 5_000), rowOf('2026-12-15', null), rowOf('2026-12-16', 1)]),
    ).toMatchObject([
      { day: '2026-12-15', runs: 2, inputTokens: 20, outputTokens: 10, costMicros: null },
      { day: '2026-12-16', runs: 1, costMicros: 1 },
    ]);
  });
});

describe('costScale', () => {
  it.each([
    [1, ['0.00', '0.01']],
    [10_000, ['0.00', '0.01']],
    [10_001, ['0.00', '0.01', '0.02']],
    [128_052, ['0.00', '0.10', '0.20']],
    [420_000, ['0.00', '0.25', '0.50']],
    [7_300_000, ['0.00', '5.00', '10.00']],
  ])('ends at a round amount above %s', (max, labels) => {
    const scale = costScale(max);

    expect(scale.ticks.map(costAmount)).toEqual(labels);
    expect(scale.top).toBeGreaterThanOrEqual(max);
  });
});
