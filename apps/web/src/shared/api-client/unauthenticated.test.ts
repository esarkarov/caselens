import { describe, expect, it } from 'vitest';

import { ApiContractError, ApiError } from './index';
import { isUnauthenticated } from './unauthenticated';

describe('isUnauthenticated', () => {
  it('is true for a 401 with or without the error body', () => {
    expect(isUnauthenticated(new ApiError(401, ''))).toBe(true);
    expect(
      isUnauthenticated(
        new ApiError(401, { error: { code: 'unauthenticated', message: 'x', requestId: 'r' } }),
      ),
    ).toBe(true);
  });

  it.each([
    ['a 403', new ApiError(403, '')],
    ['a 404', new ApiError(404, '')],
    ['a contract mismatch', new ApiContractError('/me', new Error('shape'))],
    ['no answer', new TypeError('Failed to fetch')],
    ['nothing', null],
  ])('is false for %s', (_, error) => {
    expect(isUnauthenticated(error)).toBe(false);
  });
});
