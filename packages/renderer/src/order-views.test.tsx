import * as defs from '@caselens/catalog';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { catalogRegistry } from './catalog-registry';
import { Timeline } from './components/data';
import { createRegistry, register } from './registry';
import { createHost, pageOf, renderSurface, surfaceOf } from './test-utils';

const ORDER_ID = `ds_${'9'.repeat(32)}`;
const SCANS_ID = `ds_${'8'.repeat(32)}`;
const ORDER = {
  promisedBy: '2026-11-20',
  deliveredAt: '2026-11-24',
  calendarDaysLate: 4,
  weekdaysLate: 2,
  weekdaysAfterPromise: ['2026-11-23', '2026-11-24'],
};
const SCANS = [
  { at: '2026-11-18T08:00:00Z', status: 'Picked up' },
  { at: '2026-11-22T08:00:00Z', status: 'Delayed' },
  { at: '2026-11-24T08:00:00Z', status: 'Delivered' },
];

const CLAIM = 'The delivery was 9 business days late.';
const view = surfaceOf({
  root: { type: 'Stack', children: ['claim', 'scans', 'weekdays'] },
  claim: { type: 'Text', props: { text: CLAIM } },
  scans: {
    type: 'Timeline',
    props: {
      datasetId: SCANS_ID,
      caption: 'Shipment scans',
      timeField: 'at',
      titleField: 'status',
      orderDatasetId: ORDER_ID,
    },
  },
  weekdays: { type: 'WeekdayCount', props: { orderDatasetId: ORDER_ID } },
});
const host = () =>
  createHost({
    loadDatasetPage: (id, cursor, limit) =>
      Promise.resolve(
        pageOf(
          id,
          cursor,
          limit,
          (id === ORDER_ID ? [ORDER] : SCANS).map((row, idx) => ({ idx, row })),
        ),
      ),
  });

/** The renderer of a tab that was opened before GA-4 and GA-5. */
const before = createRegistry([
  ...[...catalogRegistry].filter(([key]) => !/^(?:Timeline|WeekdayCount)@/.test(key)),
  register(
    defs.defineComponent({
      ...defs.Timeline,
      props: defs.Timeline.props.omit({ orderDatasetId: true }),
    }),
    Timeline,
  ),
]);

describe('a view that refers to the order', () => {
  it('shows the server’s numbers when the agent’s text claims another one', async () => {
    renderSurface(view, { host: host() });
    const days = await screen.findByRole('list', { name: 'Weekdays after the promise' });
    expect(within(days).getAllByRole('listitem')).toHaveLength(2);
    expect(await screen.findByText('4 calendar days late')).toBeInTheDocument();
    const byServer = screen.getByRole('group', { name: 'CaseLens' });
    expect(within(byServer).queryByText(CLAIM)).not.toBeInTheDocument();
    expect(screen.getByText(CLAIM)).toBeInTheDocument();
  });

  it('gives a tab of before a note in place of the two parts, never a count or an empty page', async () => {
    const old = host();
    const { container } = renderSurface(view, { host: old, registry: before });
    expect(await screen.findByText(CLAIM)).toBeInTheDocument();
    expect(screen.getAllByRole('note').map(({ textContent }) => textContent)).toEqual([
      'This part of the view can’t be shown (invalid content). Reload the page to try again.',
      'This part of the view can’t be shown (unknown component). Reload the page to try again.',
    ]);
    expect(container).not.toHaveTextContent(/calendar day|Weekdays after/);
    expect(old.datasetCalls).toEqual([]);
    expect(old.unsupported.map(({ type }) => type)).toEqual(['Timeline', 'WeekdayCount']);
  });
});
