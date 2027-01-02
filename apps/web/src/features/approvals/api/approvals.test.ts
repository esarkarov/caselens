import { describe, expect, it } from 'vitest';

import { ApiError } from '@/shared/api-client';

import { isAccessRefused, isRoleRefused } from './approvals';

const answered = (status: number) =>
  new ApiError(status, { error: { code: 'refused', message: 'Refused', requestId: 'r' } });

describe('a failed read of the queue', () => {
  it.each([
    ['a 401, after which the session is over', answered(401), true, false],
    ['a 403 for the role', answered(403), true, true],
    ['a 404', answered(404), false, false],
    ['a 500', answered(500), false, false],
    ['no answer', new TypeError('Failed to fetch'), false, false],
    ['no failure', null, false, false],
  ])('tells whether access and only the role is refused: %s', (_, error, access, role) => {
    expect(isAccessRefused(error)).toBe(access);
    expect(isRoleRefused(error)).toBe(role);
  });
});
