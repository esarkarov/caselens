import { describe, expect, it } from 'vitest';

import { isFinalAnswer } from './final-answer';
import { ApiContractError, ApiError } from './index';

describe('isFinalAnswer', () => {
  it.each([400, 403, 404])('is true for a %i', (status) => {
    expect(isFinalAnswer(new ApiError(status, ''))).toBe(true);
  });

  it.each([
    ['a 401, which has its own words', new ApiError(401, '')],
    ['a 429', new ApiError(429, '')],
    ['a 500', new ApiError(500, '')],
    ['a contract mismatch', new ApiContractError('/me', new Error('shape'))],
    ['no answer', new TypeError('Failed to fetch')],
    ['nothing', null],
  ])('is false for %s', (_, error) => {
    expect(isFinalAnswer(error)).toBe(false);
  });
});
