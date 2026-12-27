import type { DatasetRow, JsonObject } from '@caselens/contracts';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  DATASET_ID,
  createHost,
  expectNoSeriousA11yViolations,
  pageOf,
  renderSurface,
  single,
} from '../test-utils';
import { timeScale } from './time-scale';

const ORDER_ID = `ds_${'9'.repeat(32)}`;
const LATE_ORDER: JsonObject = {
  promisedBy: '2026-11-20',
  deliveredAt: '2026-11-30',
  calendarDaysLate: 10,
};
const SCANS: readonly (readonly [string, string])[] = [
  ['2026-11-13T08:10:00Z', 'Label created'],
  ['2026-11-14T17:40:00Z', 'Picked up'],
  ['2026-11-16T05:20:00Z', 'Arrived at hub'],
  ['2026-11-19T11:00:00Z', 'Delayed'],
  ['2026-11-24T09:30:00Z', 'Delayed'],
  ['2026-11-29T07:15:00Z', 'Out for delivery'],
  ['2026-11-30T13:05:00Z', 'Delivered'],
];

interface Setup {
  readonly order?: JsonObject | null;
  readonly scans?: typeof SCANS;
  readonly props?: Record<string, unknown>;
  readonly orderFails?: boolean;
  readonly referenced?: boolean;
}

async function show({
  order = LATE_ORDER,
  scans = SCANS,
  props,
  orderFails,
  referenced = true,
}: Setup = {}) {
  const rows: DatasetRow[] = scans.map(([at, status], idx) => ({ idx, row: { at, status } }));
  const orders: DatasetRow[] = order === null ? [] : [{ idx: 0, row: order }];
  const host = createHost({
    loadDatasetPage: (id, cursor, limit) =>
      id === ORDER_ID && orderFails === true
        ? Promise.reject(new Error('unavailable'))
        : Promise.resolve(pageOf(id, cursor, limit, id === ORDER_ID ? orders : rows)),
  });
  const surface = single('Timeline', {
    datasetId: DATASET_ID,
    caption: 'Shipment scans',
    timeField: 'at',
    titleField: 'status',
    ...(referenced ? { orderDatasetId: ORDER_ID } : {}),
    ...props,
  });
  const view = renderSurface(surface, { host });
  await screen.findAllByRole('listitem');
  await waitFor(() => Promise.resolve());
  const strip = view.container.querySelector('svg');
  return {
    ...view,
    strip,
    line: () => view.container.querySelector('[data-promise]'),
    period: () => view.container.querySelector('[data-late-period]'),
    numbers: () => [...(strip?.querySelectorAll('circle ~ text') ?? [])].map((n) => n.textContent),
  };
}

const alternative = () => screen.queryByText(/^Promised \d.*entr/)?.textContent;

describe('the promise and the late period on the time scale', () => {
  it('shows the line and the server’s number for a late delivery, and says both in words', async () => {
    const { container, line, period, numbers } = await show();
    expect(line()).toHaveTextContent('Promised 20 Nov');
    expect(period()).toHaveTextContent('10 calendar days late');
    expect(period()?.querySelector('line')).toHaveAttribute('stroke-width', '6');
    expect(numbers()).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(alternative()).toBe(
      'Promised 20 November 2026, between entries 4 and 5. From there to entry 7, the delivery: 10 calendar days late.',
    );
    await expectNoSeriousA11yViolations(container);
  });

  it('shows the number of the server, not one of its own', async () => {
    const { period } = await show({ order: { ...LATE_ORDER, calendarDaysLate: 1 } });
    expect(period()).toHaveTextContent('1 calendar day late');
  });

  it('says the same with the newest entry first', async () => {
    await show({ props: { order: 'desc' } });
    expect(alternative()).toBe(
      'Promised 20 November 2026, between entries 3 and 4. From there to entry 1, the delivery: 10 calendar days late.',
    );
  });

  const withoutNumber = { promisedBy: '2026-11-20', deliveredAt: '2026-11-30' };
  it.each<[string, Setup]>([
    [
      'an order that is not delivered',
      { order: { promisedBy: '2026-11-20', deliveredAt: null }, scans: SCANS.slice(0, 6) },
    ],
    [
      'an order that is not delivered, even with a number',
      { order: { ...LATE_ORDER, deliveredAt: null } },
    ],
    ['a delivery on time', { order: { promisedBy: '2026-11-30', deliveredAt: '2026-11-30' } }],
    ['an early delivery', { order: { promisedBy: '2026-12-02', deliveredAt: '2026-11-30' } }],
    [
      'an early delivery, even with a number',
      { order: { ...LATE_ORDER, promisedBy: '2026-12-02' } },
    ],
    [
      'an order whose delivered date is not the day of the delivered scan',
      { order: { ...LATE_ORDER, deliveredAt: '2026-11-29' } },
    ],
    ['a delivery without a delivered scan', { scans: SCANS.slice(0, 6) }],
    [
      'two delivered scans on different days',
      { scans: [...SCANS.slice(0, 6), ['2026-11-29T18:00:00Z', 'Delivered'], ...SCANS.slice(6)] },
    ],
    ['an order stored before the server counted', { order: withoutNumber }],
  ])('shows only the line for %s', async (_case, setup) => {
    const { container, line, period } = await show(setup);
    expect(line()).toHaveTextContent(/^Promised \d{1,2} (Nov|Dec)$/);
    expect(period()).toBeNull();
    expect(container).not.toHaveTextContent(/\blate\b/i);
  });

  it.each<[string, Setup]>([
    ['no promised date', { order: { deliveredAt: '2026-11-30', calendarDaysLate: 10 } }],
    ['an invalid promised date', { order: { ...LATE_ORDER, promisedBy: '2026-02-30' } }],
    ['no order', { order: null }],
    ['an order that cannot be loaded', { orderFails: true }],
    ['no reference', { referenced: false }],
  ])('leaves the scale as it was for %s', async (_case, setup) => {
    const plain = await show({ referenced: false });
    const before = plain.strip?.outerHTML;
    plain.unmount();
    const { strip, line, period } = await show(setup);
    expect(strip?.outerHTML).toBe(before);
    expect(line()).toBeNull();
    expect(period()).toBeNull();
    expect(alternative()).toBeUndefined();
  });

  it('shows neither scale nor line for scans that are not in order of time', async () => {
    const [first, second, ...rest] = SCANS;
    if (first === undefined || second === undefined) throw new Error('No scans');
    const { strip } = await show({ scans: [second, first, ...rest] });
    expect(strip).toBeNull();
    expect(alternative()).toBeUndefined();
  });

  it('grows the scale to a promise before the first scan and after the last one', async () => {
    const early = await show({ order: { promisedBy: '2026-11-10', deliveredAt: null } });
    expect(early.line()?.querySelector('line')).toHaveAttribute('x1', '0%');
    expect(alternative()).toBe('Promised 10 November 2026, before all entries.');
    expect(screen.getByText('10 Nov 2026')).toBeInTheDocument();
    early.unmount();
    const { line } = await show({ order: { promisedBy: '2026-12-04', deliveredAt: null } });
    expect(line()?.querySelector('line')).toHaveAttribute('x1', '100%');
    expect(alternative()).toBe('Promised 4 December 2026, after all entries.');
    expect(screen.getByText('4 Dec 2026')).toBeInTheDocument();
  });

  it('puts the line at the end of the promised day in UTC', async () => {
    const scans: typeof SCANS = [
      ['2026-11-19T00:00:00Z', 'Picked up'],
      ['2026-11-20T23:59:59Z', 'Out for delivery'],
      ['2026-11-21T00:00:00Z', 'Delayed'],
    ];
    await show({ scans, order: { promisedBy: '2026-11-20T03:00:00Z', deliveredAt: null } });
    expect(alternative()).toBe('Promised 20 November 2026, between entries 2 and 3.');
  });
});

describe('the place of the line', () => {
  it('is true to time where there is room', () => {
    expect(timeScale([0, 100], 40)).toEqual({
      points: [
        { x: 0, lane: 0 },
        { x: 100, lane: 0 },
      ],
      line: 40,
    });
  });

  it.each([2, 3, 7, 12, 13, 23, 24])(
    'covers none of %i points, and keeps their order, wherever it stands',
    (count) => {
      const moments = Array.from({ length: count }, (_moment, at) => at * at);
      const end = (count - 1) ** 2;
      for (let step = -2; step <= 42; step += 1) {
        const promise = (end * step) / 40;
        const { points, line } = timeScale(moments, promise);
        expect(line).not.toBeNull();
        points.forEach(({ x, lane }, at) => {
          const gap = x - (line ?? 0);
          expect(Math.abs(gap)).toBeGreaterThanOrEqual(5 - 1e-9);
          expect(gap > 0).toBe((moments[at] ?? 0) > promise);
          expect(x).toBeGreaterThanOrEqual(-1e-9);
          expect(x).toBeLessThanOrEqual(100 + 1e-9);
          const next = points.find((point, other) => other > at && point.lane === lane);
          if (next !== undefined) expect(next.x - x).toBeGreaterThanOrEqual(8.5 - 1e-9);
        });
      }
    },
  );
});
