import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  DATASET_ID,
  EMPTY_DATASET_ID,
  FAILING_DATASET_ID,
  expectNoSeriousA11yViolations,
  renderSurface,
  single,
} from '../test-utils';

const table = (datasetId: string, extra: Record<string, unknown> = {}) =>
  single('DataTable', {
    datasetId,
    caption: 'Order items',
    pageSize: 5,
    columns: [
      { key: 'sku', label: 'SKU' },
      { key: 'price', label: 'Price', kind: 'money' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    ...extra,
  });

describe('data components', () => {
  it('DataTable keeps a time and its UTC on one line', async () => {
    renderSurface(table(DATASET_ID, { columns: [{ key: 'at', label: 'At', kind: 'datetime' }] }));

    const [first] = await screen.findAllByText(/ UTC$/);
    expect(first).toHaveTextContent(/^10 Nov 2026, 09:00 UTC$/);
    expect(first).toHaveClass('whitespace-nowrap');
  });

  it('DataTable leaves room for the focus ring of its sort buttons, which are 24 px high', async () => {
    renderSurface(table(DATASET_ID));
    await screen.findByText('SKU-100');

    expect(screen.getByRole('region', { name: 'Order items' })).toHaveClass(
      'overflow-x-auto',
      '-mx-1.5',
      'px-1.5',
      'scroll-px-1.5',
    );
    expect(screen.getByRole('button', { name: /SKU/ })).toHaveClass('min-h-6');
  });

  it('DataTable scrolls until a sort button that the keyboard reaches is whole', async () => {
    const WIDTH = 200;
    renderSurface(table(DATASET_ID));
    await screen.findByText('SKU-100');
    const region = screen.getByRole('region', { name: 'Order items' });
    const place = (element: HTMLElement, left: number) => {
      vi.spyOn(element, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(left - region.scrollLeft, 0, 80, 24),
      );
    };
    vi.spyOn(region, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, WIDTH, 100));
    place(screen.getByRole('button', { name: /SKU/ }), 6);
    place(screen.getByRole('button', { name: /Price/ }), 90);
    place(screen.getByRole('button', { name: /Status/ }), 180);

    const user = userEvent.setup();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(region.scrollLeft).toBe(0);
    await user.tab();
    expect(screen.getByRole('button', { name: /Status/ })).toHaveFocus();
    expect(region.scrollLeft).toBe(180 + 80 + 6 - WIDTH);
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(region.scrollLeft).toBe(0);
  });

  it('DataTable loads pages, sorts locally and pages through a data event', async () => {
    const user = userEvent.setup();
    const { container, host } = renderSurface(table(DATASET_ID, { selectable: true }));
    expect(container.querySelector('tbody')).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByText('SKU-100')).toBeInTheDocument();
    expect(screen.getByText('10.00 USD')).toBeInTheDocument();
    expect(screen.getByText('Rows 1–5 of 12')).toBeInTheDocument();
    expect(host.datasetCalls).toEqual([[DATASET_ID, null, 5]]);

    await user.click(screen.getByRole('button', { name: /SKU/ }));
    expect(screen.getByRole('columnheader', { name: /SKU/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    const firstRow = screen.getAllByRole('row')[1];
    expect(firstRow && within(firstRow).getByText('SKU-96')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Select row 1' }));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('SKU-95')).toBeInTheDocument();
    expect(host.datasetCalls.at(-1)).toEqual([DATASET_ID, '5', 5]);
    expect(
      host.dispatched.map((interaction) => [
        interaction.event,
        interaction.route,
        interaction.payload,
      ]),
    ).toEqual([
      ['rowSelect', 'agent', { idx: 0 }],
      ['page', 'data', { cursor: '5' }],
    ]);
    await expectNoSeriousA11yViolations(container);
  });

  it('DataTable shows its pager only when there is a page to go to', async () => {
    const user = userEvent.setup();
    const pager = () => screen.queryAllByRole('button', { name: /page$/ });
    const onePage = renderSurface(table(DATASET_ID, { pageSize: 25 }));
    expect(await screen.findByText('Rows 1–12 of 12')).toBeInTheDocument();
    expect(pager()).toEqual([]);
    onePage.unmount();

    renderSurface(table(DATASET_ID, { pageSize: 10 }));
    await user.click(await screen.findByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('Rows 11–12 of 12')).toBeInTheDocument();
    expect(pager()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
  });

  it('DataTable shows empty and error rows', async () => {
    const empty = renderSurface(table(EMPTY_DATASET_ID));
    expect(await screen.findByText('No rows to show.')).toBeInTheDocument();
    empty.unmount();
    renderSurface(table(FAILING_DATASET_ID));
    expect(await screen.findByText('The rows could not be loaded.')).toBeInTheDocument();
  });

  it('Timeline lists events in order, loads more and shows empty and error states', async () => {
    const user = userEvent.setup();
    const props = {
      datasetId: DATASET_ID,
      caption: 'Shipment scans',
      timeField: 'at',
      titleField: 'status',
      detailField: 'sku',
      order: 'desc',
      pageSize: 5,
    };
    const { container, host, unmount } = renderSurface(single('Timeline', props));
    expect(screen.getByText('Loading events…')).toBeInTheDocument();
    const items = await screen.findAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items[0]).toHaveTextContent('SKU-96');
    expect(items[0]?.querySelector('time')).toHaveAttribute('datetime', '2026-11-14T09:00:00Z');
    await user.click(screen.getByRole('button', { name: 'Show more events' }));
    expect(await screen.findByText('SKU-91')).toBeInTheDocument();
    expect(host.dispatched.map((interaction) => [interaction.event, interaction.route])).toEqual([
      ['page', 'data'],
    ]);
    await expectNoSeriousA11yViolations(container);
    unmount();

    const empty = renderSurface(single('Timeline', { ...props, datasetId: EMPTY_DATASET_ID }));
    expect(await screen.findByText('No events to show.')).toBeInTheDocument();
    empty.unmount();
    renderSurface(single('Timeline', { ...props, datasetId: FAILING_DATASET_ID }));
    expect(await screen.findByText('The events could not be loaded.')).toBeInTheDocument();
  });

  it('Metric shows the server row count and never aggregates in the browser', async () => {
    const { container, host } = renderSurface(
      single('Metric', {
        label: 'Prior orders',
        datasetId: DATASET_ID,
        measure: { kind: 'count' },
        hint: 'Last 12 months',
      }),
    );
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(host.datasetCalls).toEqual([[DATASET_ID, null, 1]]);
    await expectNoSeriousA11yViolations(container);

    const sum = renderSurface(
      single('Metric', {
        label: 'Total',
        datasetId: DATASET_ID,
        measure: { kind: 'sum', field: 'price' },
      }),
    );
    expect(sum.container.querySelector('[data-fallback="invalid_props"]')).not.toBeNull();
    expect(sum.host.datasetCalls).toEqual([]);
  });
});
