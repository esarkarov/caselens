import { UsageResponse } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { USAGE_ROWS_MAX } from './service';

const row = {
  userId: globalThis.crypto.randomUUID(),
  name: 'Avery Tier1',
  day: '2026-12-01',
  runs: 1,
  inputTokens: 1,
  outputTokens: 1,
  costMicros: 1,
};
const totals = { runs: 1, inputTokens: 1, outputTokens: 1, costMicros: 1 };

describe('USAGE_ROWS_MAX', () => {
  it('is the row cap of the contract, so a full answer is never refused by its own parse', () => {
    const rows = (count: number) => Array.from({ length: count }, () => row);

    expect(UsageResponse.safeParse({ rows: rows(USAGE_ROWS_MAX), totals }).success).toBe(true);
    expect(UsageResponse.safeParse({ rows: rows(USAGE_ROWS_MAX + 1), totals }).success).toBe(false);
  });
});
