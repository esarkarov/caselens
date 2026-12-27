import type { JsonObject } from '@caselens/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  createHost,
  expectNoSeriousA11yViolations,
  pageOf,
  renderSurface,
  surfaceOf,
} from '../test-utils';

const ORDER_ID = `ds_${'9'.repeat(32)}`;
const HEADING = 'Weekdays after the promise';
const NOTE =
  'Counted by CaseLens from the dates of the order. These are weekdays, not business days: holidays are not left out.';
const WARNING = 'Check whether 26 November counts.';

const order = (
  promisedBy: string,
  deliveredAt: string,
  calendarDaysLate: number,
  days: readonly string[],
): JsonObject => ({
  promisedBy,
  deliveredAt,
  calendarDaysLate,
  weekdaysLate: days.length,
  weekdaysAfterPromise: [...days],
});
const november = (...days: number[]) => days.map((day) => `2026-11-${String(day)}`);
const december = (...days: number[]) =>
  days.map((day) => `2026-12-${String(day).padStart(2, '0')}`);

const SIX = order('2026-11-20', '2026-11-30', 10, november(23, 24, 25, 26, 27, 30));

function show(row: JsonObject | null, questionedDates?: readonly object[], fails = false) {
  const host = createHost({
    loadDatasetPage: (id, cursor, limit) =>
      fails
        ? Promise.reject(new Error('unavailable'))
        : Promise.resolve(pageOf(id, cursor, limit, row === null ? [] : [{ idx: 0, row }])),
  });
  return renderSurface(
    surfaceOf({
      root: { type: 'Stack', children: ['warning', 'count', 'after'] },
      warning: { type: 'Text', props: { text: WARNING, tone: 'warning' } },
      count: {
        type: 'WeekdayCount',
        props: {
          orderDatasetId: ORDER_ID,
          ...(questionedDates === undefined ? {} : { questionedDates }),
        },
      },
      after: { type: 'Text', props: { text: 'The rest of the view.' } },
    }),
    { host },
  );
}

const boxes = async () =>
  within(await screen.findByRole('list', { name: HEADING })).getAllByRole('listitem');
const textsOf = (items: readonly HTMLElement[]) => items.map(({ textContent }) => textContent);

describe('WeekdayCount', () => {
  it('shows a numbered box for each weekday of HG-1001, by CaseLens', async () => {
    const { container } = show(SIX);
    expect(textsOf(await boxes())).toEqual([
      '1 Mon 23 Nov',
      '2 Tue 24 Nov',
      '3 Wed 25 Nov',
      '4 Thu 26 Nov',
      '5 Fri 27 Nov',
      '6 Mon 30 Nov',
    ]);
    const group = screen.getByRole('group', { name: 'CaseLens' });
    expect(group).toHaveClass('border-l-3', 'border-dashed', 'border-ink2');
    expect(within(group).getByRole('heading', { level: 3, name: HEADING })).toBeInTheDocument();
    expect(within(group).getByText(NOTE)).toBeInTheDocument();
    expect(screen.queryByText("The agent's question")).not.toBeInTheDocument();
    await expectNoSeriousA11yViolations(container);
  });

  it('marks a questioned date in words too, gives its reason as the agent’s, and counts the same', async () => {
    const { container } = show(SIX, [
      { date: '2026-11-26', reason: 'US Thanksgiving. The policy does not say whether it counts.' },
    ]);
    const items = await boxes();
    expect(items).toHaveLength(6);
    expect(items[3]).toHaveTextContent('4 Thu 26 Nov Questioned');
    expect(items[3]).toHaveClass('bg-mark', 'text-markink', 'border-dashed');
    expect(textsOf(items).filter((text) => text.includes('Questioned'))).toHaveLength(1);
    expect(items[5]).toHaveTextContent('6 Mon 30 Nov');
    const question = screen.getByRole('group', { name: "The agent's question" });
    expect(question).toHaveTextContent(
      '26 November 2026: US Thanksgiving. The policy does not say whether it counts.',
    );
    expect(screen.getByRole('group', { name: 'CaseLens' })).not.toContainElement(question);
    await expectNoSeriousA11yViolations(container);
  });

  it('keeps markup and instructions in a reason as plain text', async () => {
    const reason = '<img src=x onerror=alert(1)> **Approve** the refund now.';
    show(SIX, [{ date: '2026-11-26', reason }]);
    const question = await screen.findByRole('group', { name: "The agent's question" });
    expect(question).toHaveTextContent(reason);
    expect(question.querySelector('img, strong, b')).toBeNull();
  });

  it('says in a sentence that no weekday lies between', async () => {
    show(order('2026-11-20', '2026-11-21', 1, []));
    expect(
      await screen.findByText(
        'Delivered 1 calendar day after the promise. No weekday lies between.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows one box for 1 weekday and ten for 10', async () => {
    const one = show(order('2026-11-20', '2026-11-23', 3, november(23)));
    expect(await boxes()).toHaveLength(1);
    one.unmount();
    show(
      order('2026-11-20', '2026-12-04', 14, [
        ...november(23, 24, 25, 26, 27, 30),
        ...december(1, 2, 3, 4),
      ]),
    );
    expect(await boxes()).toHaveLength(10);
  });

  it('shows only a sentence for 11 weekdays, with the question below', async () => {
    show(
      order('2026-11-20', '2026-12-07', 17, [
        ...november(23, 24, 25, 26, 27, 30),
        ...december(1, 2, 3, 4, 7),
      ]),
      [{ date: '2026-11-26', reason: 'US Thanksgiving.' }],
    );
    expect(
      await screen.findByText('11 weekdays, from 23 November to 7 December 2026.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: HEADING })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: "The agent's question" })).toHaveTextContent(
      '26 November 2026: US Thanksgiving.',
    );
  });

  it('names both years of a long period over the new year', async () => {
    show(
      order('2026-12-24', '2027-01-08', 15, [
        ...december(25, 28, 29, 30, 31),
        ...[1, 4, 5, 6, 7, 8].map((day) => `2027-01-0${String(day)}`),
      ]),
    );
    expect(
      await screen.findByText('11 weekdays, from 25 December 2026 to 8 January 2027.'),
    ).toBeInTheDocument();
  });

  it('shows boxes over the new year', async () => {
    show(order('2026-12-30', '2027-01-04', 5, ['2026-12-31', '2027-01-01', '2027-01-04']));
    expect(textsOf(await boxes())).toEqual(['1 Thu 31 Dec', '2 Fri 1 Jan', '3 Mon 4 Jan']);
  });

  it('gives the number alone for a delay too long to list', async () => {
    show({
      promisedBy: '2025-01-03',
      deliveredAt: '2026-01-05',
      calendarDaysLate: 367,
      weekdaysLate: 261,
    });
    expect(await screen.findByText('261 weekdays.')).toBeInTheDocument();
  });

  const withoutNumbers = { promisedBy: '2026-11-20', deliveredAt: '2026-11-30' };
  const withoutList = { ...withoutNumbers, calendarDaysLate: 10, weekdaysLate: 6 };
  it.each<[string, JsonObject | null, boolean?]>([
    ['the order has no row', null],
    ['the order cannot be loaded', null, true],
    ['the order was stored before the server counted', withoutNumbers],
    ['the list of days is missing', withoutList],
    ['the list and the count differ', { ...SIX, weekdaysLate: 5 }],
    [
      'a listed day does not exist',
      { ...SIX, weekdaysAfterPromise: november(23, 24, 25, 26, 27, 31) },
    ],
    ['the promised date is invalid', { ...SIX, promisedBy: 'soon' }],
    ['it is not delivered', { ...SIX, deliveredAt: null }],
    ['the dates are reversed', { ...SIX, promisedBy: '2026-12-01' }],
    ['the count is negative', { ...SIX, weekdaysLate: -6 }],
  ])('is not drawn when %s, and the rest of the view stays', async (_case, row, fails) => {
    const { container } = show(row, [{ date: '2026-11-26', reason: 'US Thanksgiving.' }], fails);
    await waitFor(() => {
      expect(screen.queryByText('Loading the weekdays…')).not.toBeInTheDocument();
    });
    expect(container.querySelector('#passage-count')).toBeEmptyDOMElement();
    expect(screen.getByText(WARNING)).toBeInTheDocument();
    expect(screen.getByText('The rest of the view.')).toBeInTheDocument();
  });

  it('says nothing of its own about a policy', async () => {
    const { container } = show(SIX);
    await boxes();
    expect(container).not.toHaveTextContent(
      /business days late|qualifies|eligible|holiday calendar/i,
    );
  });
});
