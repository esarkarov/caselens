import { CATALOG_VERSION } from '@caselens/catalog';
import type { DatasetRow, DatasetRowsPage, Interaction, PolicyClause } from '@caselens/contracts';
import { render } from '@testing-library/react';
import axe from 'axe-core';
import { expect } from 'vitest';

import type { RendererHost, UnsupportedReport } from './context';
import type { Registry } from './registry';
import { createSurfaceStore } from './store';
import { SurfaceRenderer } from './surface-renderer';

export const DATASET_ID = `ds_${'a'.repeat(32)}`;
export const EMPTY_DATASET_ID = `ds_${'b'.repeat(32)}`;
export const FAILING_DATASET_ID = `ds_${'c'.repeat(32)}`;
export const CLAUSE_ID = `pcl_${'d'.repeat(32)}`;
export const MISSING_CLAUSE_ID = `pcl_${'e'.repeat(32)}`;

export interface RawElement {
  readonly type: string;
  readonly v?: number;
  readonly props?: Record<string, unknown>;
  readonly children?: readonly string[];
  readonly visibleWhen?: { readonly path: string; readonly equals: unknown };
}

export function surfaceOf(
  elements: Readonly<Record<string, RawElement>>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    catalogVersion: CATALOG_VERSION,
    surfaceId: 's1',
    rev: 3,
    root: 'root',
    elements: Object.fromEntries(
      Object.entries(elements).map(([id, element]) => [id, { id, ...element }]),
    ),
    ...extra,
  };
}

export const single = (type: string, props: Record<string, unknown>) =>
  surfaceOf({ root: { type, props } });

export const ROWS: readonly DatasetRow[] = Array.from({ length: 12 }, (_row, idx) => ({
  idx,
  row: {
    sku: `SKU-${String(100 - idx)}`,
    qty: (idx % 4) + 1,
    price: { amountMinor: 1000 + idx * 250, currency: 'USD' },
    status: idx % 2 === 0 ? 'shipped' : 'pending',
    at: `2026-11-${String(10 + idx).padStart(2, '0')}T09:00:00Z`,
  },
}));

const CLAUSE: PolicyClause = {
  id: CLAUSE_ID,
  clauseKey: 'LD-1',
  title: 'Late delivery refunds',
  text: 'Refund the shipping fee when delivery is more than 5 business days late.',
  appliesTo: ['late_delivery'],
};

export function pageOf(
  datasetId: string,
  cursor: string | null,
  limit: number,
  rows: readonly DatasetRow[] = ROWS,
): DatasetRowsPage {
  const start = cursor === null ? 0 : Number(cursor);
  const items = rows.slice(start, start + limit);
  const next = start + limit;
  return {
    datasetId,
    columns: [],
    rowCount: rows.length,
    items,
    nextCursor: next < rows.length ? String(next) : null,
  };
}

export interface TestHost extends RendererHost {
  readonly dispatched: Interaction[];
  readonly unsupported: UnsupportedReport[];
  readonly datasetCalls: [string, string | null, number][];
}

export function createHost(overrides: Partial<RendererHost> = {}): TestHost {
  const dispatched: Interaction[] = [];
  const unsupported: UnsupportedReport[] = [];
  const datasetCalls: [string, string | null, number][] = [];
  return {
    dispatched,
    unsupported,
    datasetCalls,
    dispatch: (interaction) => {
      dispatched.push(interaction);
    },
    loadDatasetPage: (datasetId, cursor, limit) => {
      datasetCalls.push([datasetId, cursor, limit]);
      if (datasetId === FAILING_DATASET_ID) return Promise.reject(new Error('unavailable'));
      return Promise.resolve(
        pageOf(datasetId, cursor, limit, datasetId === EMPTY_DATASET_ID ? [] : ROWS),
      );
    },
    resolvePolicyClause: (clauseId) => Promise.resolve(clauseId === CLAUSE_ID ? CLAUSE : null),
    describeAction: () => Promise.resolve('Refunds USD 42.00 to the original payment method.'),
    allowedLinkHosts: new Set(['help.example.test']),
    onUnsupported: (report) => {
      unsupported.push(report);
    },
    ...overrides,
  };
}

export function renderSurface(
  surface: unknown,
  { host = createHost(), registry }: { host?: TestHost; registry?: Registry } = {},
) {
  const store = createSurfaceStore(surface);
  const view = render(
    registry === undefined ? (
      <SurfaceRenderer store={store} host={host} />
    ) : (
      <SurfaceRenderer store={store} host={host} registry={registry} />
    ),
  );
  return { ...view, store, host };
}

export async function expectNoSeriousA11yViolations(container: Element): Promise<void> {
  const results = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.help}`);
  expect(serious).toEqual([]);
}
