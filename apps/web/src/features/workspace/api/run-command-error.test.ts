import type { ErrorCode, ErrorReason } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { ApiContractError, ApiError } from '@/shared/api-client';

import type { RunCommandProblem } from '../models/run-command-problem';
import { runCommandProblem } from './run-command-error';

const NOT_VERIFIED = 'The request could not be verified. Reload the page and try again.';
const DAILY_CAP =
  'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.';

const refusal = (
  status: number,
  code: ErrorCode,
  message = 'Any words at all',
  { retryAfter = null, reason }: { retryAfter?: number | null; reason?: ErrorReason } = {},
) => new ApiError(status, { error: { code, message, requestId: 'r', reason } }, retryAfter);

const mapped = (error: unknown) =>
  (['start', 'retry', 'cancel'] as const).map((command) => runCommandProblem(error, command));

describe('runCommandProblem', () => {
  it.each<[string, unknown, RunCommandProblem]>([
    ['no answer', new TypeError('Failed to fetch'), { kind: 'unreached' }],
    [
      'an answer that breaks the contract',
      new ApiContractError('/me', new Error('bad')),
      { kind: 'server_error' },
    ],
    [
      'a 429 for a run cap',
      refusal(429, 'too_many_requests', DAILY_CAP),
      { kind: 'run_cap', reached: { cap: 'daily_runs', opensAt: null } },
    ],
    [
      'a 429',
      refusal(429, 'too_many_requests', 'Too many requests', { retryAfter: 45 }),
      { kind: 'rate_limited', wait: 'in 45 seconds' },
    ],
    ['a 502 of a proxy', new ApiError(502, ''), { kind: 'result_not_known' }],
    ['a 503 of a proxy', new ApiError(503, ''), { kind: 'result_not_known' }],
    ['a 504 of a proxy', new ApiError(504, ''), { kind: 'result_not_known' }],
    ['a 503 with another code', refusal(503, 'internal_error'), { kind: 'server_error' }],
    ['a 500', refusal(500, 'internal_error'), { kind: 'server_error' }],
    ['a 409', refusal(409, 'conflict'), { kind: 'run_changed' }],
    ['a 409 without an error body', new ApiError(409, ''), { kind: 'refused' }],
    ['a 401', refusal(401, 'unauthenticated'), { kind: 'signed_out' }],
    ['a 403 for the CSRF token', refusal(403, 'forbidden', NOT_VERIFIED), { kind: 'not_verified' }],
    ['a 403', refusal(403, 'forbidden'), { kind: 'refused' }],
    ['a 400', refusal(400, 'validation_failed'), { kind: 'refused' }],
    ['a 404', refusal(404, 'not_found'), { kind: 'refused' }],
  ])('maps %s the same way for each command', (_case, error, problem) => {
    expect(mapped(error)).toEqual([problem, problem, problem]);
  });

  it.each<[string, unknown, RunCommandProblem]>([
    ['a 503 of the API', refusal(503, 'service_unavailable'), { kind: 'unavailable_not_started' }],
    [
      'a 503 without model prices',
      refusal(503, 'service_unavailable', undefined, { reason: 'prices_not_set' }),
      { kind: 'prices_not_set' },
    ],
  ])('takes %s as proof that no run started, but not for a cancel', (_case, error, problem) => {
    expect(mapped(error)).toEqual([problem, problem, { kind: 'result_not_known' }]);
  });
});
