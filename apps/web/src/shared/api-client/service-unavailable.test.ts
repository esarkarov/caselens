import { describe, expect, it } from 'vitest';

import { ApiError } from './index';
import { unavailableOf } from './service-unavailable';

const envelope = (code: string) => ({
  error: { code, message: 'Any words at all', requestId: 'req-1' },
});

describe('unavailableOf', () => {
  it('reads a 503 in the API error body as reported by the server, whatever its words', () => {
    expect(unavailableOf(new ApiError(503, envelope('service_unavailable')))).toBe('reported');
  });

  it.each([
    [502, ''],
    [503, ''],
    [504, ''],
    [503, '{"error":"Service Unavailable","message":"Service Unavailable","statusCode":503}'],
    [503, '<html>Bad gateway</html>'],
  ])('reads a %i without the API error body as unconfirmed', (status, body) => {
    expect(unavailableOf(new ApiError(status, body))).toBe('unconfirmed');
  });

  it.each([
    ['a 500', new ApiError(500, envelope('internal_error'))],
    ['a 503 with another code', new ApiError(503, envelope('internal_error'))],
    ['a 502 in an error body', new ApiError(502, envelope('service_unavailable'))],
    ['a 401', new ApiError(401, envelope('unauthenticated'))],
    ['a 429', new ApiError(429, envelope('too_many_requests'))],
    ['no answer', new TypeError('Failed to fetch')],
    ['nothing', undefined],
  ])('says nothing for %s', (_, error) => {
    expect(unavailableOf(error)).toBeNull();
  });
});
