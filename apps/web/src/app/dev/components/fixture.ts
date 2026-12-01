import type { CATALOG_VERSION as CURRENT_CATALOG_VERSION } from '@caselens/catalog';
import type { ActionRef, DatasetRow, DatasetRowsPage, PolicyClause } from '@caselens/contracts';

// Typed as the catalog's literal, so tsc fails if the gallery drifts from the catalog.
const CATALOG_VERSION: typeof CURRENT_CATALOG_VERSION = '2026.12';

export const ITEMS_DATASET = `ds_${'1'.repeat(32)}`;
export const SCANS_DATASET = `ds_${'2'.repeat(32)}`;
export const PRIOR_ORDERS_DATASET = `ds_${'3'.repeat(32)}`;
const CLAUSE_ID = `pcl_${'7'.repeat(32)}`;

const STUB_DELAY_MS = 150;

const ITEMS: readonly DatasetRow[] = [
  ['MUG-01', 'Stoneware mug', 2, 1800, 'shipped'],
  ['TEA-12', 'Loose-leaf tea, 250 g', 1, 1250, 'shipped'],
  ['KET-03', 'Gooseneck kettle', 1, 6400, 'delayed'],
  ['FIL-07', 'Paper filters (100)', 3, 450, 'shipped'],
  ['SPN-02', 'Measuring spoon', 1, 390, 'delayed'],
  ['CUP-09', 'Glass cup, set of 2', 1, 2200, 'shipped'],
  ['TRY-04', 'Bamboo tray', 1, 2900, 'shipped'],
].map(([sku, product, qty, amountMinor, status], idx) => ({
  idx,
  row: { sku, product, qty, price: { amountMinor, currency: 'USD' }, status },
})) as DatasetRow[];

const SCANS: readonly DatasetRow[] = [
  ['2026-11-18T08:12:00Z', 'Label created', 'Harbor Goods warehouse'],
  ['2026-11-18T17:40:00Z', 'Picked up by carrier', 'Riverside depot'],
  ['2026-11-19T06:05:00Z', 'In transit', 'Northern sort hub'],
  ['2026-11-21T11:30:00Z', 'Delayed: weather', 'Northern sort hub'],
  ['2026-11-24T09:15:00Z', 'In transit', 'Coastal sort hub'],
  ['2026-11-26T14:50:00Z', 'Out for delivery', 'Elm Street station'],
].map(([at, status, location], idx) => ({ idx, row: { at, status, location } })) as DatasetRow[];

const PRIOR_ORDERS: readonly DatasetRow[] = Array.from({ length: 14 }, (_row, idx) => ({
  idx,
  row: { order: `ord_${String(1000 + idx)}` },
}));

const DATASETS: Readonly<Record<string, readonly DatasetRow[]>> = {
  [ITEMS_DATASET]: ITEMS,
  [SCANS_DATASET]: SCANS,
  [PRIOR_ORDERS_DATASET]: PRIOR_ORDERS,
};

const CLAUSES: Readonly<Record<string, PolicyClause>> = {
  [CLAUSE_ID]: {
    id: CLAUSE_ID,
    clauseKey: 'LD-1',
    title: 'Late delivery refunds',
    text: 'When delivery is more than 5 business days later than promised, refund the shipping fee to the original payment method.',
    appliesTo: ['late_delivery'],
  },
};

const later = <T>(value: T): Promise<T> =>
  new Promise((resolve) => {
    setTimeout(() => {
      resolve(value);
    }, STUB_DELAY_MS);
  });

export function stubLoadDatasetPage(
  datasetId: string,
  cursor: string | null,
  limit: number,
): Promise<DatasetRowsPage> {
  const rows = Object.hasOwn(DATASETS, datasetId) ? (DATASETS[datasetId] ?? []) : [];
  const start = cursor === null ? 0 : Number(cursor);
  const next = start + limit;
  return later({
    datasetId,
    columns: [],
    rowCount: rows.length,
    items: rows.slice(start, next),
    nextCursor: next < rows.length ? String(next) : null,
  });
}

export const stubResolvePolicyClause = (clauseId: string): Promise<PolicyClause | null> =>
  later(Object.hasOwn(CLAUSES, clauseId) ? (CLAUSES[clauseId] ?? null) : null);

const SUMMARIES: Readonly<Partial<Record<ActionRef['actionId'], string>>> = {
  issueRefund: 'Refunds $8.50 (shipping fee) to the original payment method for order 8f3a21.',
  sendReply: 'Sends the reply below to the customer by email.',
};

export const stubDescribeAction = (action: ActionRef): Promise<string | null> =>
  later(SUMMARIES[action.actionId] ?? null);

const text = (value: string, extra: Record<string, unknown> = {}) => ({
  type: 'Text',
  props: { text: value, ...extra },
});

const elements: Record<string, { readonly type: string; readonly [key: string]: unknown }> = {
  root: {
    type: 'Stack',
    props: { gap: 'lg' },
    children: [
      'heading',
      'status',
      'metrics',
      'filters',
      'filtered-hint',
      'evidence',
      'data',
      'missing',
      'decisions',
      'unknown',
    ],
  },
  heading: { type: 'Heading', props: { text: 'Order 8f3a21 arrived 6 business days late' } },
  status: {
    type: 'Stack',
    props: { direction: 'row', gap: 'sm', wrap: true },
    children: ['badge-late', 'badge-policy', 'intro'],
  },
  'badge-late': { type: 'Badge', props: { label: 'Late delivery', tone: 'warning' } },
  'badge-policy': { type: 'Badge', props: { label: 'Refund eligible', tone: 'success' } },
  intro: text('The carrier reported a weather delay. <b>Markup in model text stays text.</b>', {
    tone: 'muted',
    size: 'sm',
  }),
  metrics: {
    type: 'Grid',
    props: { columns: 3 },
    children: ['metric-orders', 'metric-items', 'metric-scans'],
  },
  'metric-orders': {
    type: 'Metric',
    props: { label: 'Prior orders', datasetId: PRIOR_ORDERS_DATASET, measure: { kind: 'count' } },
  },
  'metric-items': {
    type: 'Metric',
    props: { label: 'Items in order', datasetId: ITEMS_DATASET, measure: { kind: 'count' } },
  },
  'metric-scans': {
    type: 'Metric',
    props: {
      label: 'Carrier scans',
      datasetId: SCANS_DATASET,
      measure: { kind: 'count' },
      hint: 'Counted on the server from the dataset metadata.',
    },
  },
  filters: {
    type: 'FilterBar',
    props: {
      label: 'Filter order items',
      statePath: '/filters',
      filters: [
        {
          kind: 'select',
          name: 'status',
          label: 'Item status',
          options: [
            { value: 'shipped', label: 'Shipped' },
            { value: 'delayed', label: 'Delayed' },
          ],
        },
        { kind: 'text', name: 'sku', label: 'SKU contains' },
      ],
    },
  },
  'filtered-hint': {
    ...text('Showing delayed items only after the agent re-plans.', {
      tone: 'warning',
      size: 'sm',
    }),
    visibleWhen: { path: '/filters/status', equals: 'delayed' },
  },
  evidence: {
    type: 'Tabs',
    props: { label: 'Evidence', tabs: [{ label: 'Order facts' }, { label: 'Policy' }] },
    children: ['facts', 'policy-card'],
  },
  facts: {
    type: 'KeyValueList',
    props: {
      title: 'Order facts',
      items: [
        { label: 'Order total', value: { kind: 'money', amountMinor: 17_890, currency: 'USD' } },
        { label: 'Shipping fee', value: { kind: 'money', amountMinor: 850, currency: 'USD' } },
        { label: 'Promised by', value: { kind: 'date', value: '2026-11-18' } },
        { label: 'Delivered', value: { kind: 'datetime', value: '2026-11-26T14:50:00Z' } },
        { label: 'Items', value: { kind: 'number', value: 7 } },
        { label: 'Refund policy', value: { kind: 'link', text: 'Open policy', href: '/policies' } },
        {
          label: 'Carrier page',
          value: { kind: 'link', text: 'Tracking', href: 'https://carrier.invalid/track' },
        },
      ],
    },
  },
  'policy-card': {
    type: 'Card',
    props: { title: 'Applicable policy', tone: 'info' },
    children: ['citation'],
  },
  citation: {
    type: 'PolicyCitation',
    props: {
      clauseId: CLAUSE_ID,
      note: 'Delivery was 6 business days late, so the shipping fee is refundable.',
    },
  },
  data: { type: 'Grid', props: { columns: 2 }, children: ['items', 'scans'] },
  items: {
    type: 'DataTable',
    props: {
      datasetId: ITEMS_DATASET,
      caption: 'Order items',
      pageSize: 5,
      selectable: true,
      columns: [
        { key: 'sku', label: 'SKU' },
        { key: 'product', label: 'Product' },
        { key: 'qty', label: 'Qty', kind: 'number' },
        { key: 'price', label: 'Price', kind: 'money' },
        { key: 'status', label: 'Status', kind: 'badge' },
      ],
    },
  },
  scans: {
    type: 'Timeline',
    props: {
      datasetId: SCANS_DATASET,
      caption: 'Shipment scans',
      timeField: 'at',
      titleField: 'status',
      detailField: 'location',
      pageSize: 5,
    },
  },
  missing: {
    type: 'Form',
    props: {
      title: 'Missing facts',
      description: 'The agent needs these to decide whether a full refund applies.',
      statePath: '/forms/missing',
      fields: [
        { kind: 'date', name: 'deliveredOn', label: 'Delivered on', required: true },
        {
          kind: 'select',
          name: 'condition',
          label: 'Package condition',
          options: [
            { value: 'intact', label: 'Intact' },
            { value: 'damaged', label: 'Damaged' },
          ],
        },
        {
          kind: 'textarea',
          name: 'notes',
          label: 'Notes',
          help: 'Optional, up to 500 characters.',
        },
        { kind: 'checkbox', name: 'photos', label: 'Customer sent photos' },
      ],
      submitLabel: 'Send to agent',
    },
  },
  decisions: { type: 'Grid', props: { columns: 2 }, children: ['approval', 'escalation', 'draft'] },
  approval: {
    type: 'ApprovalCard',
    props: {
      title: 'Refund the shipping fee',
      rationale: 'Policy LD-1 applies: delivery was 6 business days late.',
      action: {
        actionId: 'issueRefund',
        args: { orderId: 'ord_8f3a21', amountMinor: 850, currency: 'USD' },
      },
    },
  },
  escalation: {
    type: 'ApprovalCard',
    props: {
      title: 'Escalate to tier 2',
      rationale: 'The customer asked for a manager.',
      action: { actionId: 'escalateCase', args: { reason: 'customer_request' } },
    },
  },
  draft: {
    type: 'DraftEditor',
    props: {
      title: 'Reply to customer',
      action: {
        actionId: 'sendReply',
        args: {
          body: 'Hello Sam, your order arrived later than promised, so we have refunded the $8.50 shipping fee. Sorry for the wait.',
        },
      },
    },
  },
  unknown: { type: 'Chart', props: { series: [1, 2, 3] } },
};

export const GALLERY_SURFACE = {
  schemaVersion: 1,
  catalogVersion: CATALOG_VERSION,
  surfaceId: 'gallery',
  rev: 0,
  root: 'root',
  state: {},
  elements: Object.fromEntries(
    Object.entries(elements).map(([id, element]) => [id, { id, ...element }]),
  ),
};
