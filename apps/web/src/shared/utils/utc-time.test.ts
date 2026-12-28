import { afterEach, describe, expect, it, vi } from 'vitest';

/** Loads the formatter afresh with the process in `zone`, as a browser there would load it. */
async function formatterIn(zone: string) {
  vi.stubEnv('TZ', zone);
  vi.resetModules();
  return import('./utc-time');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe.each(['Pacific/Kiritimati', 'America/Los_Angeles'])('in %s', (zone) => {
  it('shows a time in UTC, 24-hour, with the zone named', async () => {
    const { formatUtcDateTime } = await formatterIn(zone);
    expect(new Date('2026-12-23T22:56:00.000Z').getTimezoneOffset()).not.toBe(0);

    expect(formatUtcDateTime('2026-12-23T22:56:00.000Z')).toBe('23 Dec 2026, 22:56 UTC');
    expect(formatUtcDateTime('2026-12-31T23:59:59.999Z')).toBe('31 Dec 2026, 23:59 UTC');
    expect(formatUtcDateTime('2027-01-01T00:00:00.000Z')).toBe('1 Jan 2027, 00:00 UTC');
    expect(formatUtcDateTime('2026-12-24T13:05:00.000Z')).toBe('24 Dec 2026, 13:05 UTC');
  });

  it('shows the seconds only when asked to', async () => {
    const { formatUtcDateTime } = await formatterIn(zone);

    expect(formatUtcDateTime('2026-12-23T22:56:04.000Z', { seconds: true })).toBe(
      '23 Dec 2026, 22:56:04 UTC',
    );
    expect(formatUtcDateTime('2026-12-31T23:59:59.999Z', { seconds: true })).toBe(
      '31 Dec 2026, 23:59:59 UTC',
    );
    expect(formatUtcDateTime('2027-01-01T00:00:00.000Z', { seconds: true })).toBe(
      '1 Jan 2027, 00:00:00 UTC',
    );
    expect(formatUtcDateTime('2026-12-23T22:56:04.000Z')).toBe('23 Dec 2026, 22:56 UTC');
  });

  it('shows a date alone on its UTC day, with no zone', async () => {
    const { formatUtcDate } = await formatterIn(zone);

    expect(formatUtcDate('2026-12-23')).toBe('23 Dec 2026');
    expect(formatUtcDate('2026-12-31T23:59:59.999Z')).toBe('31 Dec 2026');
    expect(formatUtcDate('2027-01-01T00:00:00.000Z')).toBe('1 Jan 2027');
  });
});
