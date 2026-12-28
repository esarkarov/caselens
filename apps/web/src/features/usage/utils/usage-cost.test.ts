import type { UsageRow } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { costAmount, costScale, costWords, usageByDay } from './usage-cost';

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

describe('usageByDay', () => {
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
