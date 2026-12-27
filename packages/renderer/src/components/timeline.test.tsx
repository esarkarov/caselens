import type { DatasetRow, JsonValue } from '@caselens/contracts';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createSurfaceStore } from '../store';
import { SurfaceRenderer } from '../surface-renderer';
import {
  DATASET_ID,
  createHost,
  expectNoSeriousA11yViolations,
  pageOf,
  renderSurface,
  single,
} from '../test-utils';
import { timeScale } from './time-scale';

const day = (date: number) => `2026-11-${String(date).padStart(2, '0')}T09:00:00Z`;

const rowsAt = (times: readonly (JsonValue | undefined)[]): DatasetRow[] =>
  times.map((at, idx) => ({
    idx,
    row: { ...(at === undefined ? {} : { at }), what: `scan ${String(idx + 1)}`, where: 'Hub' },
  }));

const days = (count: number) => rowsAt(Array.from({ length: count }, (_day, at) => day(at + 1)));

const surface = (extra: Record<string, unknown> = {}) =>
  single('Timeline', {
    datasetId: DATASET_ID,
    caption: 'Shipment scans',
    timeField: 'at',
    titleField: 'what',
    detailField: 'where',
    ...extra,
  });

const hostOf = (rows: readonly DatasetRow[]) =>
  createHost({
    loadDatasetPage: (id, cursor, limit) => Promise.resolve(pageOf(id, cursor, limit, rows)),
  });

async function show(rows: readonly DatasetRow[], extra: Record<string, unknown> = {}) {
  const view = renderSurface(surface(extra), { host: hostOf(rows) });
  await screen.findAllByRole('listitem');
  const titles = () => screen.getAllByText(/^scan \d+$/).map((node) => node.textContent);
  return { ...view, strip: () => view.container.querySelector('svg'), titles };
}

const scans = (...numbers: number[]) => numbers.map((number) => `scan ${String(number)}`);

describe('Timeline rows', () => {
  it('shows number, time, title and detail of each entry in one row', async () => {
    const { container } = await show(days(2));
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent('22 Nov 2026, 09:00 UTCscan 2Hub');
    expect(rows[1]?.querySelector('time')).toHaveClass('whitespace-nowrap');
    await expectNoSeriousA11yViolations(container);
  });

  it('shows all of 8 entries', async () => {
    const { titles } = await show(days(8));
    expect(titles()).toEqual(scans(1, 2, 3, 4, 5, 6, 7, 8));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the first 3 and last 3 of 12, says what is left out, and opens the rest', async () => {
    const user = userEvent.setup();
    const { container, titles, strip } = await show(days(12));
    expect(titles()).toEqual(scans(1, 2, 3, 10, 11, 12));
    expect(screen.getByText('Entries 4 to 9 are not shown.')).toBeInTheDocument();
    expect(strip()?.querySelectorAll('circle')).toHaveLength(12);
    await expectNoSeriousA11yViolations(container);

    const button = screen.getByRole('button', { name: 'Show all 12 entries' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);

    expect(titles()).toEqual(scans(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12));
    expect(screen.queryByText(/are not shown/)).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleName('Show fewer entries');
  });

  it('folds nothing while more pages are on the server, nor after they were asked for', async () => {
    const user = userEvent.setup();
    const { titles, strip } = await show(days(12), { pageSize: 10 });
    expect(titles()).toHaveLength(10);
    expect(strip()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show more events' }));
    expect(await screen.findByText('scan 12')).toBeInTheDocument();
    expect(titles()).toHaveLength(12);
    expect(strip()).not.toBeNull();
  });

  it('hides nothing behind a button that a read-only host has disabled', async () => {
    render(
      <fieldset disabled>
        <SurfaceRenderer store={createSurfaceStore(surface())} host={hostOf(days(12))} />
      </fieldset>,
    );
    expect(await screen.findByText('scan 5')).toBeInTheDocument();
    expect(screen.getAllByText(/^scan \d+$/)).toHaveLength(12);
  });

  it('keeps the order of the data when the entries are not in order of time', async () => {
    const { titles, strip } = await show(rowsAt([day(3), day(1), day(2)]));
    expect(titles()).toEqual(scans(1, 2, 3));
    expect(strip()).toBeNull();
  });

  it('turns ordered data around when the view asks for the newest first', async () => {
    const { titles, strip } = await show(days(3), { order: 'desc' });
    expect(titles()).toEqual(scans(3, 2, 1));
    expect(strip()).not.toBeNull();
  });
});

describe('Timeline time scale', () => {
  it('is a picture of the rows: hidden from screen readers, numbered, with the two outer dates', async () => {
    const { strip } = await show(days(3));
    const figure = strip()?.closest('[aria-hidden="true"]');
    expect(figure).not.toBeNull();
    const numbers = [...(strip()?.querySelectorAll('text') ?? [])].map((node) => node.textContent);
    expect(numbers).toEqual(['1', '2', '3']);
    expect(within(figure as HTMLElement).getByText('1 Nov 2026')).toBeInTheDocument();
    expect(within(figure as HTMLElement).getByText('3 Nov 2026')).toBeInTheDocument();
  });

  it.each([
    ['fewer than 3 entries', [day(1), day(2)]],
    ['a missing time', [day(1), undefined, day(3)]],
    ['a null time', [day(1), null, day(3)]],
    ['a time that is no date', [day(1), 'yesterday', day(3)]],
    ['a time that only looks like a date to a browser', [day(1), '2', day(3)]],
    ['a time without its zone', [day(1), '2026-11-02T09:00:00', day(3)]],
    ['a day that does not exist', [day(1), '2026-11-31T09:00:00Z', day(3)]],
    ['a number for a time', [day(1), 5, day(3)]],
    ['equal times', [day(1), day(1), day(1)]],
  ])('is left out for %s, and every row stays', async (_case, times) => {
    const { strip, titles } = await show(rowsAt(times));
    expect(strip()).toBeNull();
    expect(titles()).toHaveLength(times.length);
  });

  it('puts each entry at its true distance in time', () => {
    expect(timeScale([0, 25, 100])).toEqual({
      points: [
        { x: 0, lane: 0 },
        { x: 25, lane: 0 },
        { x: 100, lane: 0 },
      ],
      line: null,
    });
  });

  it('gives the same place to the same moment in either direction', () => {
    expect(timeScale([100, 25, 0]).points.map(({ x }) => x)).toEqual([100, 25, 0]);
  });

  it('moves points apart just enough, and keeps them on the scale and in order', () => {
    const near = timeScale([0, 1, 50, 99.5, 100]).points.map(({ x }) => x);
    expect(near).toEqual([0, 8.5, 50, 91.5, 100]);

    const crowded = timeScale(Array.from({ length: 24 }, (_time, at) => at / 100)).points;
    for (const lane of [0, 1]) {
      const xs = crowded.filter((point) => point.lane === lane).map(({ x }) => x);
      expect(xs).toHaveLength(12);
      expect(xs[0]).toBeGreaterThanOrEqual(0);
      expect(xs.at(-1)).toBeLessThanOrEqual(100);
      xs.slice(1).forEach((x, at) => {
        expect(x - (xs[at] ?? 0)).toBeGreaterThanOrEqual(8.5 - 1e-9);
      });
    }
  });
});
