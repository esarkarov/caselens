import { estimateCostMicros } from '@caselens/agent';
import { DEFAULT_ORGANIZATION_SETTINGS } from '@caselens/contracts';
import { RUN_CAP_DEFAULTS } from '@caselens/db';
import { describe, expect, it } from 'vitest';

import { reservedCost, spendRefusal, withInputBudget, worstCaseUsage } from './caps';

const PRICES = { inputMicrosPerMillionTokens: 2_000_000, outputMicrosPerMillionTokens: 10_000_000 };

describe('the worst case of one attempt', () => {
  const usage = worstCaseUsage({
    maxInputTokens: RUN_CAP_DEFAULTS.runMaxInputTokens,
    maxOutputTokens: DEFAULT_ORGANIZATION_SETTINGS.runMaxOutputTokens,
  });

  it('is the input budget and almost twice the output budget', () => {
    expect(usage).toEqual({ inputTokens: 200_000, outputTokens: 15_999 });
  });

  it('costs 559,990 micros at 2 and 10 dollars, so 89 runs fit under the default ceiling', () => {
    const cost = estimateCostMicros(usage, PRICES) ?? 0;

    expect(cost).toBe(559_990);
    expect(Math.floor(RUN_CAP_DEFAULTS.monthlySpendCeilingMicros / cost)).toBe(89);
  });
});

describe('reservedCost', () => {
  const run = { maxInputTokens: 1, maxOutputTokens: 1 };

  it.each([
    ['a first attempt, whatever it has used so far', 1, 40n, 100n],
    ['a first attempt that passed its worst case', 1, 130n, 130n],
    ['a retried run, with its earlier cost', 2, 40n, 140n],
  ])('counts %s', (_name, attempt, costMicros, expected) => {
    expect(reservedCost({ ...run, attempt, costMicros }, 100n)).toBe(expected);
  });
});

describe('spendRefusal', () => {
  const spend = { recorded: 300n, committed: 300n, attempt: 100n };

  it.each([
    ['room for the attempt to the last unit', {}, 400n, null],
    ['only the reservations', { committed: 301n }, 400n, 'other_runs_active'],
    ['only the real cost', { recorded: 301n, committed: 301n }, 400n, 'monthly_spend'],
    ['both', { recorded: 301n, committed: 900n }, 400n, 'monthly_spend'],
    ['a ceiling that is reached, for a free attempt', { attempt: 0n }, 300n, 'monthly_spend'],
    [
      'no cost and a ceiling of zero',
      { recorded: 0n, committed: 0n, attempt: 0n },
      0n,
      'monthly_spend',
    ],
    ['an attempt larger than the ceiling', { recorded: 0n, committed: 0n }, 99n, 'monthly_spend'],
  ])('%s', (_name, patch, ceiling, expected) => {
    expect(spendRefusal({ ...spend, ...patch, ceiling })).toBe(expected);
  });
});

describe('withInputBudget', () => {
  const stored = {
    maxSteps: 1,
    maxToolCalls: 1,
    maxOutputTokens: 1,
    timeoutMs: 1,
    repairAttempts: 0,
  };

  it('keeps the budget of a run and gives one from before the setting the default', () => {
    expect(withInputBudget({ ...stored, maxInputTokens: 7 }).maxInputTokens).toBe(7);
    expect(withInputBudget(stored).maxInputTokens).toBe(RUN_CAP_DEFAULTS.runMaxInputTokens);
  });
});
