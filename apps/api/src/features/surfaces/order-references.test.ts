import { newId, type JsonObject, type Surface } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { checkOrderReferences } from './order-references';

const ORDER_ID = newId('dataset');
const OTHER_ID = newId('dataset');
const WEEKDAYS = ['2026-12-31', '2027-01-01', '2027-01-04'];

function viewOf(...elements: { type: string; props: JsonObject }[]): Surface {
  return {
    schemaVersion: 1,
    catalogVersion: '2026.12',
    surfaceId: 'case-view',
    rev: 0,
    root: 'e0',
    elements: Object.fromEntries(
      elements.map(({ type, props }, index) => [
        `e${String(index)}`,
        { id: `e${String(index)}`, type, v: 1, props },
      ]),
    ),
    state: {},
  };
}

const count = (orderDatasetId: string, ...dates: string[]) => ({
  type: 'WeekdayCount',
  props: {
    orderDatasetId,
    ...(dates.length === 0
      ? {}
      : { questionedDates: dates.map((date) => ({ date, reason: 'A holiday?' })) }),
  },
});
const scans = (orderDatasetId?: string) => ({
  type: 'Timeline',
  props: {
    datasetId: OTHER_ID,
    caption: 'Scans',
    timeField: 'at',
    titleField: 'status',
    ...(orderDatasetId === undefined ? {} : { orderDatasetId }),
  },
});

function finder(row: JsonObject | null) {
  const asked: string[] = [];
  return {
    asked,
    find: (datasetId: string) => {
      asked.push(datasetId);
      return Promise.resolve(datasetId === ORDER_ID ? row : null);
    },
  };
}

describe('checkOrderReferences', () => {
  it('asks for nothing when a view has no reference to an order', async () => {
    const { asked, find } = finder(null);
    expect(await checkOrderReferences(viewOf(scans()), find)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('reads each order once and accepts its weekdays, over the new year too', async () => {
    const { asked, find } = finder({ weekdaysAfterPromise: WEEKDAYS });
    const view = viewOf(scans(ORDER_ID), count(ORDER_ID, ...WEEKDAYS));
    expect(await checkOrderReferences(view, find)).toEqual([]);
    expect(asked).toEqual([ORDER_ID]);
  });

  it('names every wrong reference, and does not judge the dates below it', async () => {
    const { asked, find } = finder({ weekdaysAfterPromise: WEEKDAYS });
    const issues = await checkOrderReferences(
      viewOf(scans(OTHER_ID), count(OTHER_ID, '2027-01-01')),
      find,
    );
    expect(issues.map(({ path, code }) => [path, code])).toEqual([
      ['/elements/e0/props/orderDatasetId', 'not_the_order'],
      ['/elements/e1/props/orderDatasetId', 'not_the_order'],
    ]);
    expect(issues[0]?.message).toContain('Use the datasetId that getOrder returned');
    expect(asked).toEqual([OTHER_ID]);
  });

  it('tells which dates may be questioned', async () => {
    const { find } = finder({ weekdaysAfterPromise: WEEKDAYS });
    const issues = await checkOrderReferences(
      viewOf(count(ORDER_ID, '2027-01-01', '2027-01-02')),
      find,
    );
    expect(issues).toEqual([
      {
        path: '/elements/e0/props/questionedDates/1/date',
        code: 'not_a_counted_weekday',
        message:
          '2027-01-02 is not one of the weekdays that are counted. Question only a day from Monday to Friday between 2026-12-31 and 2027-01-04, or leave it out.',
      },
    ]);
  });

  it.each([
    ['no list', {}],
    ['an empty list', { weekdaysAfterPromise: [] }],
    ['something else than a list', { weekdaysAfterPromise: '2027-01-01' }],
  ])('lets no date be questioned when the order has %s', async (_name, row) => {
    const issues = await checkOrderReferences(
      viewOf(count(ORDER_ID, '2027-01-01')),
      finder(row).find,
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('Leave out questionedDates.');
  });
});
