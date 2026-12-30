import { expect, it } from 'vitest';

import { addDays } from './utc-day';

it('adds and removes days across a change of year', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
});
