import type { ErrorCode, Interaction, SessionActionsResponse } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { ApiContractError, ApiError } from '@/shared/api-client';

import { declineProblem } from './decline-error';

const offer = {
  actionId: 'issueRefund',
  args: { orderId: 'ORD-8F3A21', amountMinor: 600, currency: 'USD' },
} as const;

const interaction: Interaction = {
  surfaceId: 'case-view',
  rev: 3,
  elementId: 'refund',
  event: 'reject',
  route: 'agent',
  payload: { actionId: 'issueRefund', reason: 'The parcel arrived.' },
  clientEventId: '0b9f7c52-5c1e-4a51-9a3e-0d6c2f1b7a10',
};

const refusal = (
  status: number,
  code: ErrorCode,
  message = 'Any words at all',
  retryAfter: number | null = null,
) => new ApiError(status, { error: { code, message, requestId: 'r' } }, retryAfter);

const problem = (error: unknown, fresh: SessionActionsResponse | null = null) =>
  declineProblem(error, interaction, offer, fresh);

const NOT_ACCEPTED = 'The server did not accept this rejection.';

describe('declineProblem', () => {
  it.each<[string, unknown, string]>([
    ['a 400', refusal(400, 'validation_failed'), NOT_ACCEPTED],
    ['a 401', refusal(401, 'unauthenticated'), 'Not done: you are signed out.'],
    ['a 403', refusal(403, 'forbidden'), 'Not done: your role cannot do this.'],
    [
      'a 403 for the CSRF token',
      refusal(
        403,
        'forbidden',
        'The request could not be verified. Reload the page and try again.',
      ),
      'Not done: this page is out of date. Reload the page, then try again.',
    ],
    [
      'a denied action',
      refusal(403, 'action_denied', 'The action was denied: unknown_target'),
      'Not done. The server denied it because the order or customer of this case could not be found.',
    ],
    [
      'a 404',
      refusal(404, 'not_found'),
      'The server did not find this proposal, or it cannot store a rejection yet. Reload the page to see the case as it is now.',
    ],
    [
      'a 429 for a run cap',
      refusal(
        429,
        'too_many_requests',
        'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.',
      ),
      'Not started: your organization has reached its daily limit of agent runs, so no run was started. Runs can start again after midnight UTC.',
    ],
    ['a 418 it does not know', new ApiError(418, ''), NOT_ACCEPTED],
  ])('is final after %s', (_case, error, words) => {
    expect(problem(error)).toEqual({ words, final: true, unknown: false });
  });

  it('can be sent again after a 429', () => {
    expect(problem(refusal(429, 'too_many_requests', 'Too many requests', 45))).toEqual({
      words:
        'Not done: too many requests in a short time, so the server did nothing. Retry in 45 seconds.',
      final: false,
      unknown: false,
    });
  });

  it.each<[string, unknown]>([
    ['no answer', new TypeError('Failed to fetch')],
    [
      'an answer that breaks the contract',
      new ApiContractError('/sessions/x/actions/decline', new Error('bad')),
    ],
    ['a 500', refusal(500, 'internal_error')],
    ['a 501 it does not know', new ApiError(501, '')],
    ['a 502', new ApiError(502, '')],
    ['a 503 of a proxy', new ApiError(503, '')],
    ['a 503 of the API', refusal(503, 'service_unavailable')],
    ['a 504', new ApiError(504, '')],
  ])('does not know the result after %s', (_case, error) => {
    expect(problem(error)).toEqual({
      words:
        'The answer of the server did not arrive, so it is not known whether the rejection was stored. You can send the same rejection again.',
      final: false,
      unknown: true,
    });
  });

  it('explains a 409 from the fresh read', () => {
    const conflict = refusal(409, 'conflict');

    expect(problem(conflict, { surfaceRev: 4, offers: [], actions: [] })).toEqual({
      words: 'The card changed while you were writing.',
      final: true,
      unknown: false,
    });
    expect(problem(conflict)).toEqual({
      words: 'The server did not store the rejection. Try again.',
      final: false,
      unknown: false,
    });
  });
});
