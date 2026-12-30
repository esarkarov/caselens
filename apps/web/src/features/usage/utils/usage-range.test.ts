import { describe, expect, it } from 'vitest';

import { dayRangeOf, defaultRange } from './usage-range';

describe('dayRangeOf and defaultRange', () => {
  it('shows the last included day of a query', () => {
    expect(dayRangeOf({ from: '2026-12-01', to: '2026-12-08' })).toEqual({
      from: '2026-12-01',
      through: '2026-12-07',
    });
  });

  it('starts with the last seven UTC days, today included, whatever the local hour', () => {
    expect(defaultRange(new Date('2026-12-17T23:59:59.999Z'))).toEqual({
      from: '2026-12-11',
      through: '2026-12-17',
    });
    expect(defaultRange(new Date('2026-12-18T00:00:00.000Z'))).toEqual({
      from: '2026-12-12',
      through: '2026-12-18',
    });
  });
});
