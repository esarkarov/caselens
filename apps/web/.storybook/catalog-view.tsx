import type { DatasetRow, JsonObject, PolicyClause } from '@caselens/contracts';
import {
  SurfaceRenderer,
  createSurfaceStore,
  type Registry,
  type RendererHost,
} from '@caselens/renderer';
import { useState } from 'react';

const datasetId = (digit: string) => `ds_${digit.repeat(32)}`;

export const ITEMS = datasetId('1');
export const SCANS = datasetId('2');
export const LATE_ORDER = datasetId('3');
export const LONG_DELAY = datasetId('4');
export const EMPTY = datasetId('5');
export const UNREADABLE = datasetId('6');
export const NEVER_ANSWERS = datasetId('7');
export const CLAUSE = `pcl_${'1'.repeat(32)}`;
export const MISSING_CLAUSE = `pcl_${'2'.repeat(32)}`;

const DATASETS: Readonly<Record<string, readonly JsonObject[]>> = {
  [ITEMS]: Array.from({ length: 12 }, (_item, at) => ({
    item: `Teapot lid, size ${String(at + 1)}`,
    quantity: 1200 + at,
    price: { amountMinor: 1200 + at * 50, currency: 'USD' },
    ordered: `2026-03-${String(at + 1).padStart(2, '0')}`,
    packed: `2026-03-${String(at + 2).padStart(2, '0')}T09:30:00Z`,
    state: at % 2 === 0 ? 'Shipped' : 'Waiting',
  })),
  [SCANS]: [
    { at: '2026-11-13T08:10:00Z', status: 'Label created', place: 'Exampleton' },
    { at: '2026-11-14T17:40:00Z', status: 'Picked up', place: 'Exampleton' },
    { at: '2026-11-16T05:20:00Z', status: 'Arrived at hub', place: 'Samplebridge' },
    { at: '2026-11-19T11:00:00Z', status: 'Delayed', place: 'Samplebridge' },
    { at: '2026-11-24T09:30:00Z', status: 'Delayed', place: 'Samplebridge' },
    { at: '2026-11-29T07:15:00Z', status: 'Out for delivery', place: 'Placeholder Bay' },
    { at: '2026-11-30T13:05:00Z', status: 'Delivered', place: 'Placeholder Bay' },
  ],
  [LATE_ORDER]: [
    {
      promisedBy: '2026-11-20',
      deliveredAt: '2026-11-30',
      calendarDaysLate: 10,
      weekdaysLate: 6,
      weekdaysAfterPromise: [
        '2026-11-23',
        '2026-11-24',
        '2026-11-25',
        '2026-11-26',
        '2026-11-27',
        '2026-11-30',
      ],
    },
  ],
  [LONG_DELAY]: [
    {
      promisedBy: '2026-09-01',
      deliveredAt: '2026-11-30',
      calendarDaysLate: 90,
      weekdaysLate: 64,
    },
  ],
  [EMPTY]: [],
};

const POLICY: PolicyClause = {
  id: CLAUSE,
  clauseKey: 'LD-1',
  title: 'Late delivery',
  text: 'If a parcel arrives more than 5 business days after the promise, the shipping fee may be refunded.',
  appliesTo: ['late_delivery'],
};

/** Answers like the server, page by page, from the invented rows above. */
const loadDatasetPage: RendererHost['loadDatasetPage'] = (id, cursor, limit) => {
  if (id === NEVER_ANSWERS) return new Promise(() => undefined);
  const rows = DATASETS[id];
  if (rows === undefined) return Promise.reject(new Error('Invented failure'));
  const start = Number(cursor ?? 0);
  const next = start + limit;
  return Promise.resolve({
    datasetId: id,
    columns: [],
    rowCount: rows.length,
    items: rows.map((row, idx): DatasetRow => ({ idx, row })).slice(start, next),
    nextCursor: next < rows.length ? String(next) : null,
  });
};

export const INVENTED_HOST: RendererHost = {
  dispatch: () => undefined,
  loadDatasetPage,
  resolvePolicyClause: (id) => Promise.resolve(id === CLAUSE ? POLICY : null),
  describeAction: ({ actionId }) =>
    Promise.resolve(
      actionId === 'issueRefund'
        ? 'Refund 12.00 USD on order EX-1001'
        : 'Send this email reply to the customer',
    ),
  allowedLinkHosts: new Set(['help.example']),
  onUnsupported: () => undefined,
};

interface Part {
  readonly type: string;
  readonly v?: number;
  readonly props?: JsonObject;
  readonly children?: readonly string[];
  readonly visibleWhen?: { readonly path: string; readonly equals: string };
}

export interface CatalogViewProps {
  readonly parts: Readonly<Record<string, Part>>;
  /** The parts at the top level of the view; without it, all of them. */
  readonly top?: readonly string[];
  readonly state?: JsonObject;
  readonly host?: Partial<RendererHost>;
  readonly registry?: Registry;
}

/** A case view as the agent would propose it, drawn by the renderer from invented data. */
export function CatalogView({ parts, top, state = {}, host, registry }: CatalogViewProps) {
  const [view] = useState(() => ({
    store: createSurfaceStore({
      schemaVersion: 1,
      catalogVersion: '2026.12',
      surfaceId: 'example',
      rev: 1,
      root: 'root',
      elements: {
        root: { id: 'root', type: 'Stack', children: top ?? Object.keys(parts) },
        ...Object.fromEntries(Object.entries(parts).map(([id, part]) => [id, { id, ...part }])),
      },
      state,
    }),
    host: { ...INVENTED_HOST, ...host },
  }));
  return <SurfaceRenderer {...view} {...(registry && { registry })} />;
}
