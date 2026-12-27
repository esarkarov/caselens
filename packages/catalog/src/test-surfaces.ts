import { CATALOG_VERSION } from './catalog';

export const DATASET_ID = `ds_${'a'.repeat(32)}`;
export const CLAUSE_ID = `pcl_${'b'.repeat(32)}`;

type RawElement = Record<string, unknown> & { type: string };

export function surfaceOf(
  elements: Record<string, RawElement>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    catalogVersion: CATALOG_VERSION,
    surfaceId: 's1',
    rev: 0,
    root: 'root',
    elements: Object.fromEntries(
      Object.entries(elements).map(([id, element]) => [id, { id, ...element }]),
    ),
    ...extra,
  };
}

export const SAMPLE_PROPS: Readonly<Record<string, Record<string, unknown>>> = {
  Stack: { direction: 'row', gap: 'lg' },
  Grid: { columns: 2 },
  Card: { title: 'Recommended resolution', tone: 'info' },
  Tabs: { label: 'Evidence', tabs: [{ label: 'Summary' }] },
  Heading: { text: 'Order 8f3a21 is late' },
  Text: { text: 'The carrier reported a delay on 24 November.' },
  Badge: { label: 'Late', tone: 'warning' },
  KeyValueList: {
    items: [
      { label: 'Order total', value: { kind: 'money', amountMinor: 4200, currency: 'USD' } },
      { label: 'Promised', value: { kind: 'date', value: '2026-11-20' } },
      { label: 'Help article', value: { kind: 'link', text: 'Refunds', href: '/policies' } },
    ],
  },
  PolicyCitation: { clauseId: CLAUSE_ID, note: 'Delivery was 6 business days late.' },
  DataTable: {
    datasetId: DATASET_ID,
    caption: 'Order items',
    columns: [
      { key: 'sku', label: 'SKU' },
      { key: 'price', label: 'Price', kind: 'money' },
    ],
  },
  Timeline: {
    datasetId: DATASET_ID,
    caption: 'Shipment scans',
    timeField: 'at',
    titleField: 'status',
  },
  Metric: { label: 'Prior orders', datasetId: DATASET_ID, measure: { kind: 'count' } },
  Form: {
    title: 'Missing facts',
    statePath: '/forms/missing',
    fields: [
      { kind: 'date', name: 'deliveredOn', label: 'Delivered on', required: true },
      {
        kind: 'select',
        name: 'condition',
        label: 'Condition',
        options: [{ value: 'damaged', label: 'Damaged' }],
      },
    ],
  },
  FilterBar: {
    label: 'Filter orders',
    statePath: '/filters',
    filters: [{ kind: 'text', name: 'sku', label: 'SKU' }],
  },
  ApprovalCard: {
    title: 'Refund shipping fee',
    rationale: 'Policy LD-1 applies.',
    action: { actionId: 'issueRefund', args: { orderId: 'ord_8f3a21', amountMinor: 4200 } },
  },
  DraftEditor: {
    title: 'Reply to customer',
    action: { actionId: 'sendReply', args: { body: 'Hello, we have refunded the shipping fee.' } },
  },
  WeekdayCount: {
    orderDatasetId: DATASET_ID,
    questionedDates: [{ date: '2026-11-26', reason: 'US Thanksgiving.' }],
  },
};

export function singleComponentSurface(type: string, props: unknown): Record<string, unknown> {
  if (type === 'Tabs') {
    return surfaceOf({
      root: { type, props, children: ['panel'] },
      panel: { type: 'Text', props: { text: 'Panel' } },
    });
  }
  return surfaceOf({ root: { type, props } });
}
