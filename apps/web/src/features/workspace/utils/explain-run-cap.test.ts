import { describe, expect, it } from 'vitest';

import { ApiError } from '@/shared/api-client';

import { runCapReached } from '../api/run-cap-answer';
import { describeRunCap } from './explain-run-cap';

const DAILY =
  'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.';
const MONTHLY =
  "Your organization has reached this month's spending limit for agent runs. Runs can start again on the first day of next month (UTC).";

const refusal = (message: string, retryAfterSeconds: number | null, status = 429) =>
  new ApiError(
    status,
    { error: { code: 'too_many_requests', message, requestId: 'r' } },
    retryAfterSeconds,
  );

const NOW = Date.parse('2026-12-24T09:30:00.000Z');

describe('runCapReached', () => {
  it('reads the daily cap and when it opens from Retry-After', () => {
    expect(runCapReached(refusal(DAILY, 52_200), NOW)).toEqual({
      cap: 'daily_runs',
      opensAt: new Date('2026-12-25T00:00:00.000Z'),
    });
  });

  it('reads the monthly ceiling', () => {
    expect(runCapReached(refusal(MONTHLY, 657_000), NOW)).toEqual({
      cap: 'monthly_spend',
      opensAt: new Date('2027-01-01T00:00:00.000Z'),
    });
  });

  it('leaves a short rate limit, another status and other words alone', () => {
    expect(runCapReached(refusal('Too many requests', 20), NOW)).toBeNull();
    expect(runCapReached(refusal(DAILY, 20, 503), NOW)).toBeNull();
    expect(runCapReached(refusal('constructor', 20), NOW)).toBeNull();
    expect(runCapReached(new Error(DAILY), NOW)).toBeNull();
    expect(runCapReached(new ApiError(429, 'not json', 20), NOW)).toBeNull();
  });
});

describe('describeRunCap', () => {
  it('names the cap and the UTC date and time it opens, not a number of seconds', () => {
    expect(describeRunCap({ cap: 'daily_runs', opensAt: new Date(NOW + 52_200_000) })).toBe(
      'Not started: your organization has reached its daily limit of agent runs, so no run was started. Runs can start again on 25 December 2026 at 00:00 UTC.',
    );
    expect(
      describeRunCap({ cap: 'monthly_spend', opensAt: new Date('2027-01-01T00:00:00.400Z') }),
    ).toBe(
      "Not started: your organization has reached this month's spending limit for agent runs, so no run was started. Runs can start again on 1 January 2027 at 00:00 UTC.",
    );
  });

  it('says that other runs hold the rest, without a time or an amount', () => {
    expect(describeRunCap({ cap: 'other_runs', opensAt: null })).toBe(
      "Not started: other agent runs are still working, and together they could reach this month's spending limit. Try again when one of them has finished.",
    );
  });

  it('falls back to the rule when the server gave no time', () => {
    expect(describeRunCap({ cap: 'daily_runs', opensAt: null })).toMatch(
      /start again after midnight UTC\.$/,
    );
    expect(describeRunCap({ cap: 'monthly_spend', opensAt: null })).toMatch(
      /start again next month\.$/,
    );
  });
});
