import { describe, expect, it } from 'vitest';

import { UsageQuery, UsageResponse, UsageRow } from './index';

const row = {
  userId: globalThis.crypto.randomUUID(),
  name: 'Avery Tier1',
  day: '2026-12-14',
  runs: 3,
  inputTokens: 1200,
  outputTokens: 300,
  costMicros: 4500,
};

const totals = { runs: 3, inputTokens: 1200, outputTokens: 300, costMicros: 4500 };

describe('UsageQuery', () => {
  it('takes two UTC days, the first inclusive and the second exclusive', () => {
    expect(UsageQuery.parse({ from: '2026-12-01', to: '2026-12-02' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-02',
    });
  });

  it('allows at most 92 days', () => {
    expect(UsageQuery.safeParse({ from: '2026-09-01', to: '2026-12-02' }).success).toBe(true);
    expect(UsageQuery.safeParse({ from: '2026-09-01', to: '2026-12-03' }).success).toBe(false);
  });

  it.each([
    ['no days', {}],
    ['no end', { from: '2026-12-01' }],
    ['an empty range', { from: '2026-12-02', to: '2026-12-02' }],
    ['an end before the start', { from: '2026-12-02', to: '2026-12-01' }],
    ['a time of day', { from: '2026-12-01T00:00:00Z', to: '2026-12-02' }],
    ['a day that does not exist', { from: '2026-02-30', to: '2026-03-02' }],
    ['an unknown key', { from: '2026-12-01', to: '2026-12-02', userId: 'someone' }],
  ])('refuses %s', (_label, query) => {
    expect(UsageQuery.safeParse(query).success).toBe(false);
  });
});

describe('UsageRow and UsageResponse', () => {
  it('holds counts and a cost per member and day, and nothing else', () => {
    expect(UsageRow.parse(row)).toEqual(row);
    expect(UsageRow.parse({ ...row, costMicros: null }).costMicros).toBeNull();
    expect(UsageRow.safeParse({ ...row, model: 'some-model' }).success).toBe(false);
    expect(UsageRow.safeParse({ ...row, runs: 0 }).success).toBe(false);
    expect(UsageRow.safeParse({ ...row, inputTokens: 1.5 }).success).toBe(false);
    expect(UsageRow.safeParse({ ...row, costMicros: -1 }).success).toBe(false);
    expect(UsageRow.safeParse({ ...row, name: 'x'.repeat(201) }).success).toBe(false);
  });

  it('can say how many runs have no recorded cost and how many were test runs', () => {
    const counted = { runsWithoutCost: 1, testRuns: 2 };
    expect(UsageRow.parse({ ...row, ...counted })).toEqual({ ...row, ...counted });
    const answer = { rows: [{ ...row, ...counted }], totals: { ...totals, ...counted } };
    expect(UsageResponse.parse(answer)).toEqual(answer);
    expect(UsageRow.safeParse({ ...row, runsWithoutCost: -1 }).success).toBe(false);
    expect(UsageRow.safeParse({ ...row, testRuns: 0.5 }).success).toBe(false);
  });

  it('refuses a count past the safe integer range', () => {
    expect(UsageRow.safeParse({ ...row, inputTokens: Number.MAX_SAFE_INTEGER + 1 }).success).toBe(
      false,
    );
  });

  it('holds at most 5,000 rows and strict totals', () => {
    const rows = (count: number) => Array.from({ length: count }, () => row);
    expect(UsageResponse.safeParse({ rows: rows(5_000), totals }).success).toBe(true);
    expect(UsageResponse.safeParse({ rows: rows(5_001), totals }).success).toBe(false);
    expect(
      UsageResponse.safeParse({ rows: [], totals: { ...totals, costMicros: null } }).success,
    ).toBe(true);
    expect(
      UsageResponse.safeParse({ rows: [], totals: { ...totals, organizationId: 'org' } }).success,
    ).toBe(false);
  });
});
