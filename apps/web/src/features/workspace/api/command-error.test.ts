import { DenialReason, ErrorCode, type ErrorReason } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { ApiContractError, ApiError } from '@/shared/api-client';

import { errorOutcome } from './command-error';
import type { Outcome } from '../models/command-outcome';

type Mapped = Outcome | 'conflict';

const NOT_VERIFIED = 'The request could not be verified. Reload the page and try again.';
const DAILY_CAP =
  'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.';

const refusal = (
  status: number,
  code: ErrorCode,
  message = 'Any words at all',
  { retryAfter = null, reason }: { retryAfter?: number | null; reason?: ErrorReason } = {},
) => new ApiError(status, { error: { code, message, requestId: 'r', reason } }, retryAfter);

const both = (error: unknown) => [errorOutcome(error, 'action'), errorOutcome(error, 'agent')];

describe('errorOutcome', () => {
  it.each<[string, unknown, Mapped]>([
    ['no answer', new TypeError('Failed to fetch'), { kind: 'unreached' }],
    [
      'an answer that breaks the contract',
      new ApiContractError('/me', new Error('bad')),
      { kind: 'server_error' },
    ],
    ['a 401', refusal(401, 'unauthenticated'), { kind: 'signed_out' }],
    ['a 403', refusal(403, 'forbidden'), { kind: 'forbidden' }],
    ['a 403 for the CSRF token', refusal(403, 'forbidden', NOT_VERIFIED), { kind: 'not_verified' }],
    ['a 404', refusal(404, 'not_found'), { kind: 'gone' }],
    ['a 409', refusal(409, 'conflict'), 'conflict'],
    [
      'a 429',
      refusal(429, 'too_many_requests', 'Too many requests', { retryAfter: 45 }),
      { kind: 'rate_limited', wait: 'in 45 seconds' },
    ],
    [
      'a 429 without a time',
      refusal(429, 'too_many_requests'),
      { kind: 'rate_limited', wait: 'in a moment' },
    ],
    [
      'a 429 for a run cap',
      refusal(429, 'too_many_requests', DAILY_CAP),
      { kind: 'run_cap', reached: { cap: 'daily_runs', opensAt: null } },
    ],
    ['a 500', refusal(500, 'internal_error'), { kind: 'server_error' }],
    ['a 500 without an error body', new ApiError(500, ''), { kind: 'server_error' }],
    ['a 501 it does not know', new ApiError(501, ''), { kind: 'server_error' }],
    ['a 502 in an error body', refusal(502, 'internal_error'), { kind: 'server_error' }],
    ['a 503 with another code', refusal(503, 'internal_error'), { kind: 'server_error' }],
    ['a 504 in an error body', refusal(504, 'internal_error'), { kind: 'server_error' }],
    ['a 502 of a proxy', new ApiError(502, ''), { kind: 'result_not_known' }],
    ['a 503 of a proxy', new ApiError(503, ''), { kind: 'result_not_known' }],
    ['a 504 of a proxy', new ApiError(504, ''), { kind: 'result_not_known' }],
    ['a 418 it does not know', new ApiError(418, ''), { kind: 'unreached' }],
  ])('maps %s the same way on both routes', (_case, error, outcome) => {
    expect(both(error)).toEqual([outcome, outcome]);
  });

  it.each<[string, unknown, Mapped, Mapped]>([
    ['a 400', refusal(400, 'validation_failed'), { kind: 'changed' }, { kind: 'agent_invalid' }],
    [
      'a 400 with the general code',
      refusal(400, 'bad_request'),
      { kind: 'changed' },
      { kind: 'agent_invalid' },
    ],
    [
      'a 503 of the API',
      refusal(503, 'service_unavailable'),
      { kind: 'result_not_known' },
      { kind: 'unavailable_not_sent' },
    ],
    [
      'a 503 without model prices',
      refusal(503, 'service_unavailable', undefined, { reason: 'prices_not_set' }),
      { kind: 'result_not_known' },
      { kind: 'prices_not_set' },
    ],
  ])('maps %s by its route', (_case, error, action, agent) => {
    expect(both(error)).toEqual([action, agent]);
  });

  it.each(DenialReason.options)('names the denial %s', (reason) => {
    const denied = refusal(403, 'action_denied', `The action was denied: ${reason}`);

    expect(both(denied)).toEqual([
      { kind: 'denied', reason },
      { kind: 'denied', reason },
    ]);
  });

  it.each(['The action was denied: too_late', 'Denied'])(
    'keeps a denial without a reason it knows: %s',
    (message) => {
      expect(errorOutcome(refusal(403, 'action_denied', message), 'action')).toEqual({
        kind: 'denied',
        reason: null,
      });
    },
  );

  it.each(ErrorCode.options)('goes by the status of a 404, not by its code %s', (code) => {
    expect(errorOutcome(refusal(404, code), 'action')).toEqual({ kind: 'gone' });
  });

  it('reads a 403 with a code it does not know as forbidden', () => {
    const body = { error: { code: 'teapot', message: 'No', requestId: 'r' } };

    expect(errorOutcome(new ApiError(403, body), 'action')).toEqual({ kind: 'forbidden' });
  });
});
