import { afterEach, describe, expect, it, vi } from 'vitest';

/** Loads the formats afresh with the process in `zone`, as a browser there would load them. */
async function formatsIn(zone: string) {
  vi.stubEnv('TZ', zone);
  vi.resetModules();
  return import('./format');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe.each(['Pacific/Kiritimati', 'America/Los_Angeles'])('dates in %s', (zone) => {
  it('shows a date alone on its UTC day, with no zone', async () => {
    const { formatDate } = await formatsIn(zone);
    expect(new Date('2026-11-20T00:00:00Z').getTimezoneOffset()).not.toBe(0);

    expect(formatDate('2026-11-20')).toBe('20 Nov 2026');
    expect(formatDate('2026-12-31T23:59:59.999Z')).toBe('31 Dec 2026');
    expect(formatDate('2027-01-01T00:00:00Z')).toBe('1 Jan 2027');
  });

  it('shows a time in UTC, 24-hour, with the zone named', async () => {
    const { formatDateTime } = await formatsIn(zone);

    expect(formatDateTime('2026-11-13T08:10:00Z')).toBe('13 Nov 2026, 08:10 UTC');
    expect(formatDateTime('2026-11-13T13:05:00Z')).toBe('13 Nov 2026, 13:05 UTC');
    expect(formatDateTime('2026-12-31T23:59:59.999Z')).toBe('31 Dec 2026, 23:59 UTC');
    expect(formatDateTime('2027-01-01T00:00:00Z')).toBe('1 Jan 2027, 00:00 UTC');
    expect(formatDateTime('2027-01-01T02:00:00+04:00')).toBe('31 Dec 2026, 22:00 UTC');
  });

  it.each([
    'yesterday',
    '8',
    '2026-02-30',
    '2026-02-30T10:00:00Z',
    '2026-13-01',
    '20/11/2026',
    '2026-11-20T08:10',
    '',
  ])('shows %j as it is, never as another date', async (value) => {
    const { formatCell, formatDate, formatDateTime } = await formatsIn(zone);

    expect(formatDate(value)).toBeNull();
    expect(formatDateTime(value)).toBeNull();
    expect(formatCell('date', value)).toBe(value);
    expect(formatCell('datetime', value)).toBe(value);
  });

  it('shows a dash for a missing date', async () => {
    const { formatCell } = await formatsIn(zone);

    expect(formatCell('date', undefined)).toBe('—');
    expect(formatCell('datetime', null)).toBe('—');
  });
});
