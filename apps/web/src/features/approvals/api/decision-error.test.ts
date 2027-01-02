import { describe, expect, it } from 'vitest';

import { ApiContractError, ApiError } from '@/shared/api-client';

import { classifyDecisionError } from './decision-error';

const answered = (status: number, code: string, message = 'Refused') =>
  new ApiError(status, { error: { code, message, requestId: 'r' } });

const denied = (reason: string) =>
  answered(403, 'action_denied', `The action was denied: ${reason}`);

describe('classifyDecisionError', () => {
  it.each([
    [
      'an answer that breaks the contract',
      new ApiContractError('/approvals', null),
      'server_error',
    ],
    ['no answer', new TypeError('Failed to fetch'), 'unreached'],
    ['a 400', answered(400, 'validation_failed'), 'invalid'],
    ['a 401', answered(401, 'unauthenticated'), 'signed_out'],
    ['a 403 for the role', answered(403, 'forbidden'), 'forbidden'],
    [
      'a 403 for the CSRF token',
      answered(
        403,
        'forbidden',
        'The request could not be verified. Reload the page and try again.',
      ),
      'not_verified',
    ],
    ['a denial of the own request', denied('self_approval'), 'self_approval'],
    ['a denial above the limit', denied('approver_limit'), 'approver_limit'],
    ['a denial for another reason', denied('requester_not_authorized'), 'refused'],
    ['a denial without a reason', answered(403, 'action_denied'), 'refused'],
    ['a 404', answered(404, 'not_found'), 'gone'],
    ['a 500', answered(500, 'internal_error'), 'server_error'],
    ['a 503 with another code', answered(503, 'internal_error'), 'server_error'],
    ['a 503 of the API', answered(503, 'service_unavailable'), 'result_not_known'],
    ['a 502 of a proxy', new ApiError(502, null), 'result_not_known'],
    ['a 503 of a proxy', new ApiError(503, null), 'result_not_known'],
    ['a 504 of a proxy', new ApiError(504, null), 'result_not_known'],
    ['a status that no rule names', new ApiError(418, null), 'unreached'],
  ] as const)('reads %s', (_, error, kind) => {
    expect(classifyDecisionError(error)).toEqual({ kind });
  });

  it.each([
    [30, 'in 30 seconds'],
    [null, 'in a moment'],
  ])('reads a 429 with a wait of %s seconds', (seconds, wait) => {
    expect(classifyDecisionError(new ApiError(429, null, seconds))).toEqual({
      kind: 'rate_limited',
      wait,
    });
  });

  it('leaves a 409 to a fresh read of the request', () => {
    expect(classifyDecisionError(answered(409, 'conflict'))).toBe('conflict');
  });
});
