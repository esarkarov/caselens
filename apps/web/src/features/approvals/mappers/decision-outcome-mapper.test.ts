import { describe, expect, it } from 'vitest';

import { ApiContractError, ApiError } from '@/shared/api-client';

import { createApprovalItem } from '../testing/approval-request';
import { mapActionRecordToOutcome, mapErrorToOutcome } from './decision-outcome-mapper';

function createApiError(status: number, code: string, message = 'Refused') {
  return new ApiError(status, { error: { code, message, requestId: 'r' } });
}

function createDenial(reason: string) {
  return createApiError(403, 'action_denied', `The action was denied: ${reason}`);
}

describe('mapErrorToOutcome', () => {
  it.each([
    [
      'an answer that breaks the contract',
      new ApiContractError('/approvals', null),
      'server_error',
    ],
    ['no answer', new TypeError('Failed to fetch'), 'unreached'],
    ['a 400', createApiError(400, 'validation_failed'), 'invalid'],
    ['a 401', createApiError(401, 'unauthenticated'), 'signed_out'],
    ['a 403 for the role', createApiError(403, 'forbidden'), 'forbidden'],
    [
      'a 403 for the CSRF token',
      createApiError(
        403,
        'forbidden',
        'The request could not be verified. Reload the page and try again.',
      ),
      'not_verified',
    ],
    ['a denial of the own request', createDenial('self_approval'), 'self_approval'],
    ['a denial above the limit', createDenial('approver_limit'), 'approver_limit'],
    ['a denial for another reason', createDenial('requester_not_authorized'), 'refused'],
    ['a denial without a reason', createApiError(403, 'action_denied'), 'refused'],
    ['a 404', createApiError(404, 'not_found'), 'gone'],
    ['a 500', createApiError(500, 'internal_error'), 'server_error'],
    ['a 503 with another code', createApiError(503, 'internal_error'), 'server_error'],
    ['a 503 of the API', createApiError(503, 'service_unavailable'), 'result_not_known'],
    ['a 502 of a proxy', new ApiError(502, null), 'result_not_known'],
    ['a 503 of a proxy', new ApiError(503, null), 'result_not_known'],
    ['a 504 of a proxy', new ApiError(504, null), 'result_not_known'],
    ['a status that no rule names', new ApiError(418, null), 'unreached'],
  ] as const)('reads %s', (_, error, kind) => {
    expect(mapErrorToOutcome(error)).toEqual({ kind });
  });

  it.each([
    [30, 'in 30 seconds'],
    [null, 'in a moment'],
  ])('reads a 429 with a wait of %s seconds', (seconds, wait) => {
    expect(mapErrorToOutcome(new ApiError(429, null, seconds))).toEqual({
      kind: 'rate_limited',
      wait,
    });
  });

  it('leaves a 409 to a fresh read of the request', () => {
    expect(mapErrorToOutcome(createApiError(409, 'conflict'))).toBe('conflict');
  });
});

describe('mapActionRecordToOutcome', () => {
  it('reads a request that still waits after a decision as refused by the server', () => {
    const { action } = createApprovalItem({ action: { status: 'pending_approval' } });
    expect(mapActionRecordToOutcome(action)).toEqual({ kind: 'refused' });
  });

  it('keeps the reason of a denial', () => {
    const { action } = createApprovalItem({
      action: { status: 'denied', denialReason: 'exceeds_refundable' },
    });
    expect(mapActionRecordToOutcome(action)).toEqual({
      kind: 'denied',
      reason: 'exceeds_refundable',
    });
  });
});
