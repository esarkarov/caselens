import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/shared/api-client';

import { runCapReached } from './run-cap-answer';

const DAILY =
  'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.';
const MONTHLY =
  "Your organization has reached this month's spending limit for agent runs. Runs can start again on the first day of next month (UTC).";

const answer = (status: number, message: unknown, retryAfterSeconds: number | null = 60) =>
  new ApiError(
    status,
    { error: { code: 'too_many_requests', message, requestId: 'r' } },
    retryAfterSeconds,
  );

describe('runCapReached', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['daily_runs', DAILY],
    ['monthly_spend', MONTHLY],
  ])('knows %s without a time when the server named none', (cap, message) => {
    expect(runCapReached(answer(429, message, null))).toEqual({ cap, opensAt: null });
  });

  it('knows a refusal because of other runs by its reason, whatever its words', () => {
    const refusal = (status: number) =>
      new ApiError(
        status,
        {
          error: {
            code: 'too_many_requests',
            message: 'Other words',
            requestId: 'r',
            reason: 'other_runs_active',
          },
        },
        30,
      );
    expect(runCapReached(refusal(429))).toEqual({ cap: 'other_runs', opensAt: null });
    expect(runCapReached(refusal(503))).toBeNull();
  });

  it('counts Retry-After from now', () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T09:30:00.000Z') });

    expect(runCapReached(answer(429, DAILY, 90))?.opensAt).toEqual(
      new Date('2026-12-24T09:31:30.000Z'),
    );
  });

  it.each([400, 401, 403, 404, 409, 418, 500, 502, 503, 504])(
    'takes no %i for a cap, whatever its words',
    (status) => {
      expect(runCapReached(answer(status, DAILY))).toBeNull();
    },
  );

  it.each<[string, unknown]>([
    ['no body', null],
    ['a body without an error', {}],
    ['an error that is no object', { error: DAILY }],
    ['an error without a message', { error: { code: 'too_many_requests' } }],
    ['a message that is no text', { error: { message: 7 } }],
    ['a message it does not know', { error: { message: 'Too many requests' } }],
  ])('says nothing for a 429 with %s', (_case, body) => {
    expect(runCapReached(new ApiError(429, body, 60))).toBeNull();
  });
});
