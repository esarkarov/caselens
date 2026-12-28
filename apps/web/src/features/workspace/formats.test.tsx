import type { Surface } from '@caselens/contracts';
import type { RendererHost } from '@caselens/renderer';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const DATES = ['2026-11-20', '2026-09-05', '2026-12-31', '2027-01-01', '2028-02-29'];
const TIMES = [
  '2026-11-13T08:10:00Z',
  '2026-11-13T13:05:00Z',
  '2026-11-13T23:59:59.999Z',
  '2026-11-14T00:00:00Z',
  '2026-12-31T23:59:00Z',
  '2027-01-01T00:00:00Z',
];
const AMOUNTS = [
  [600, 'USD'],
  [5, 'GBP'],
  [0, 'EUR'],
  [123_456_789, 'EUR'],
] as const;

const host: RendererHost = {
  dispatch: () => undefined,
  loadDatasetPage: () => Promise.reject(new Error('unused')),
  resolvePolicyClause: () => Promise.resolve(null),
  describeAction: () => Promise.resolve(null),
  allowedLinkHosts: new Set(),
  onUnsupported: () => undefined,
};

const surface: Surface = {
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 0,
  root: 'facts',
  elements: {
    facts: {
      id: 'facts',
      type: 'KeyValueList',
      v: 1,
      props: {
        items: [
          ...DATES.map((value) => ({ label: value, value: { kind: 'date', value } })),
          ...TIMES.map((value) => ({ label: value, value: { kind: 'datetime', value } })),
          ...AMOUNTS.map(([amountMinor, currency]) => ({
            label: currency,
            value: { kind: 'money', amountMinor, currency },
          })),
        ],
      },
    },
  },
  state: {},
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** The renderer exports no date format (Gate A), so what it draws is held to the web's here. */
describe.each(['Pacific/Kiritimati', 'America/Los_Angeles'])(
  'formats of the renderer and the web in %s',
  (zone) => {
    it('are the same for every shared example', async () => {
      vi.stubEnv('TZ', zone);
      vi.resetModules();
      const { SurfaceRenderer, createSurfaceStore } = await import('@caselens/renderer');
      const { formatUtcDate, formatUtcDateTime } = await import('@/shared/utils/utc-time');
      const { formatMinor } = await import('@/shared/utils/money');

      const { container } = render(
        <SurfaceRenderer store={createSurfaceStore(surface)} host={host} />,
      );

      const drawn = [...container.querySelectorAll('dd')].map(({ textContent }) => textContent);
      expect(drawn).toEqual([
        ...DATES.map((value) => formatUtcDate(value)),
        ...TIMES.map((value) => formatUtcDateTime(value)),
        ...AMOUNTS.map(([amountMinor, currency]) => formatMinor(amountMinor, currency)),
      ]);
      expect(drawn).toContain('20 Nov 2026');
      expect(drawn).toContain('13 Nov 2026, 08:10 UTC');
      expect(drawn).toContain('6.00 USD');
    });
  },
);
