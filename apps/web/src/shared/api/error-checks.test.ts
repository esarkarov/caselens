import { describe, expect, it } from 'vitest';

import { ApiContractError, ApiError } from './api-error';
import {
  canKeepContent,
  classifyApiError,
  getDenialReason,
  getUnavailability,
  isContractBroken,
  isFinalAnswer,
  isForbidden,
  isRateLimited,
  isRequestNotVerified,
  isUnauthenticated,
} from './error-checks';

const NO_CONNECTION = new TypeError('Failed to fetch');
const CONTRACT_BROKEN = new ApiContractError('/me', new Error('shape'));
const NOT_VERIFIED = createEnvelope(
  'forbidden',
  'The request could not be verified. Reload the page and try again.',
);

function createEnvelope(code: string, message = 'Any words at all') {
  return { error: { code, message, requestId: 'req-1' } };
}

function createAbortReason(): unknown {
  const controller = new AbortController();
  controller.abort();
  return controller.signal.reason;
}

describe('classifyApiError', () => {
  it.each([
    ['a broken contract', CONTRACT_BROKEN, { kind: 'contract_broken' }],
    ['an aborted request', createAbortReason(), { kind: 'aborted' }],
    ['no connection', NO_CONNECTION, { kind: 'unreachable' }],
    ['something that is no error', 'broken', { kind: 'unreachable' }],
    ['nothing', undefined, { kind: 'unreachable' }],
    [
      'a 429 with a waiting time',
      new ApiError(429, '', 45),
      { kind: 'rate_limited', retryAfterSeconds: 45 },
    ],
    [
      'a 429 without a waiting time',
      new ApiError(429, ''),
      { kind: 'rate_limited', retryAfterSeconds: null },
    ],
    [
      'a 503 of our API',
      new ApiError(503, createEnvelope('service_unavailable')),
      { kind: 'unavailable', unavailability: 'reported' },
    ],
    [
      'a 502 of a proxy',
      new ApiError(502, '<html>Bad gateway</html>'),
      { kind: 'unavailable', unavailability: 'unconfirmed' },
    ],
    [
      'a 504 of a proxy',
      new ApiError(504, ''),
      { kind: 'unavailable', unavailability: 'unconfirmed' },
    ],
    ['a 500', new ApiError(500, createEnvelope('internal_error')), { kind: 'server_error' }],
    [
      'a 503 with another code',
      new ApiError(503, createEnvelope('internal_error')),
      { kind: 'server_error' },
    ],
    ['a 400', new ApiError(400, createEnvelope('validation_failed')), { kind: 'invalid' }],
    ['a 401', new ApiError(401, ''), { kind: 'unauthenticated' }],
    ['a 403 for the token', new ApiError(403, NOT_VERIFIED), { kind: 'not_verified' }],
    [
      'a 403 for a denied action',
      new ApiError(403, createEnvelope('action_denied', 'The action was denied: self_approval')),
      { kind: 'action_denied', reason: 'self_approval' },
    ],
    [
      'a 403 for a denied action without a reason',
      new ApiError(403, createEnvelope('action_denied')),
      { kind: 'action_denied', reason: null },
    ],
    ['a 403 for the role', new ApiError(403, createEnvelope('forbidden')), { kind: 'forbidden' }],
    ['a 403 without a body', new ApiError(403, ''), { kind: 'forbidden' }],
    ['a 404', new ApiError(404, ''), { kind: 'not_found' }],
    ['a 409', new ApiError(409, createEnvelope('conflict')), { kind: 'conflict' }],
    ['a 300', new ApiError(300, ''), { kind: 'unexpected_status', status: 300 }],
    ['a 413', new ApiError(413, ''), { kind: 'unexpected_status', status: 413 }],
    ['a 418', new ApiError(418, ''), { kind: 'unexpected_status', status: 418 }],
  ])('gives %s one kind', (_, error, classification) => {
    expect(classifyApiError(error)).toEqual(classification);
  });
});

describe('isContractBroken', () => {
  it('is true only for an answer that breaks its contract', () => {
    expect(isContractBroken(CONTRACT_BROKEN)).toBe(true);
    expect(isContractBroken(new ApiError(500, ''))).toBe(false);
    expect(isContractBroken(NO_CONNECTION)).toBe(false);
    expect(isContractBroken({ name: 'ApiContractError' })).toBe(false);
    expect(isContractBroken(null)).toBe(false);
  });
});

describe('isUnauthenticated', () => {
  it('is true for a 401 with or without the error body', () => {
    expect(isUnauthenticated(new ApiError(401, ''))).toBe(true);
    expect(isUnauthenticated(new ApiError(401, createEnvelope('unauthenticated')))).toBe(true);
  });

  it.each([
    ['a 403', new ApiError(403, '')],
    ['a 404', new ApiError(404, '')],
    ['a contract mismatch', CONTRACT_BROKEN],
    ['no answer', NO_CONNECTION],
    ['nothing', null],
  ])('is false for %s', (_, error) => {
    expect(isUnauthenticated(error)).toBe(false);
  });
});

describe('isForbidden', () => {
  it('is true for every 403', () => {
    expect(isForbidden(new ApiError(403, ''))).toBe(true);
    expect(isForbidden(new ApiError(403, NOT_VERIFIED))).toBe(true);
  });

  it.each([
    ['a 401', new ApiError(401, '')],
    ['no answer', NO_CONNECTION],
    ['an object that is no error', { status: 403 }],
    ['nothing', null],
  ])('is false for %s', (_, error) => {
    expect(isForbidden(error)).toBe(false);
  });
});

describe('isRequestNotVerified', () => {
  it('tells a refused token from every other 403', () => {
    expect(isRequestNotVerified(new ApiError(403, NOT_VERIFIED))).toBe(true);
    const denied = createEnvelope('action_denied', NOT_VERIFIED.error.message);
    const role = createEnvelope('forbidden', 'Not allowed for your role');
    expect(isRequestNotVerified(new ApiError(403, denied))).toBe(false);
    expect(isRequestNotVerified(new ApiError(403, role))).toBe(false);
    expect(isRequestNotVerified(new ApiError(401, NOT_VERIFIED))).toBe(false);
    expect(isRequestNotVerified(NO_CONNECTION)).toBe(false);
  });
});

describe('isRateLimited', () => {
  it('is true for a 429 and nothing else, also not for a 503 with a waiting time', () => {
    expect(isRateLimited(new ApiError(429, {}, 45))).toBe(true);
    expect(isRateLimited(new ApiError(503, {}, 30))).toBe(false);
    expect(isRateLimited(NO_CONNECTION)).toBe(false);
    expect(isRateLimited(undefined)).toBe(false);
  });
});

describe('isFinalAnswer', () => {
  it.each([400, 403, 404])('is true for a %i', (status) => {
    expect(isFinalAnswer(new ApiError(status, ''))).toBe(true);
  });

  it.each([
    ['a 401, which has its own words', new ApiError(401, '')],
    ['a 429', new ApiError(429, '')],
    ['a 500', new ApiError(500, '')],
    ['a contract mismatch', CONTRACT_BROKEN],
    ['no answer', NO_CONNECTION],
    ['nothing', null],
  ])('is false for %s', (_, error) => {
    expect(isFinalAnswer(error)).toBe(false);
  });
});

describe('canKeepContent', () => {
  it.each([400, 401, 403, 404])('is false for a %i', (status) => {
    expect(canKeepContent(new ApiError(status, ''))).toBe(false);
  });

  it.each([
    ['a 429', new ApiError(429, '')],
    ['a 500', new ApiError(500, '')],
    ['a contract mismatch', CONTRACT_BROKEN],
    ['no answer', NO_CONNECTION],
    ['no error', null],
  ])('is true for %s', (_, error) => {
    expect(canKeepContent(error)).toBe(true);
  });
});

describe('getUnavailability', () => {
  it('reads a 503 in the API error body as reported by the server, whatever its words', () => {
    const error = new ApiError(503, createEnvelope('service_unavailable'));
    expect(getUnavailability(error)).toBe('reported');
  });

  it.each([
    [502, ''],
    [503, ''],
    [504, ''],
    [503, '{"error":"Service Unavailable","message":"Service Unavailable","statusCode":503}'],
    [503, '<html>Bad gateway</html>'],
  ])('reads a %i without the API error body as unconfirmed', (status, body) => {
    expect(getUnavailability(new ApiError(status, body))).toBe('unconfirmed');
  });

  it.each([
    ['a 500', new ApiError(500, createEnvelope('internal_error'))],
    ['a 503 with another code', new ApiError(503, createEnvelope('internal_error'))],
    ['a 502 in an error body', new ApiError(502, createEnvelope('service_unavailable'))],
    ['a 401', new ApiError(401, createEnvelope('unauthenticated'))],
    ['a 429', new ApiError(429, createEnvelope('too_many_requests'))],
    ['no answer', NO_CONNECTION],
    ['nothing', undefined],
  ])('says nothing for %s', (_, error) => {
    expect(getUnavailability(error)).toBeNull();
  });
});

describe('getDenialReason', () => {
  it('reads the reason after the words of the server', () => {
    const body = createEnvelope('action_denied', 'The action was denied: approver_limit');
    expect(getDenialReason(new ApiError(403, body))).toBe('approver_limit');
  });

  it.each([
    ['other words', new ApiError(403, createEnvelope('action_denied'))],
    ['a body that is text', new ApiError(403, 'The action was denied: approver_limit')],
    ['no answer', NO_CONNECTION],
    ['nothing', null],
  ])('is null for %s', (_, error) => {
    expect(getDenialReason(error)).toBeNull();
  });
});
