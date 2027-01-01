import { catalog } from '@caselens/catalog';
import {
  READ_PREVIEW_MAX_ROWS,
  newId,
  type CaseSummary,
  type JsonObject,
  type RunUsage,
  type SurfaceIssue,
} from '@caselens/contracts';

import type { AgentPorts, CurrentSurface } from './ports';
import type {
  AgentHooks,
  ModelWarningCode,
  ToolDecision,
  ToolFinishEvent,
  ToolStartEvent,
} from './runner';

export const SUMMARY: CaseSummary = {
  id: newId('case'),
  externalRef: 'HG-1001',
  type: 'late_delivery',
  status: 'open',
  subject: 'Why is order 8f3a21 late?',
  customerRef: 'CUS-0001',
  orderRef: 'ORD-8F3A21',
};

const ROWS: Readonly<Record<string, readonly JsonObject[]>> = {
  getCase: [{ externalRef: 'HG-1001', customerMessage: 'Why is it late?' }],
  getOrder: [
    {
      orderRef: 'ORD-8F3A21',
      promisedBy: '2026-11-20',
      deliveredAt: '2026-11-30',
      calendarDaysLate: 10,
      weekdaysLate: 6,
      carrier: 'Northline Freight',
      shippingFeeMinor: 600,
      currency: 'USD',
    },
  ],
  getShipmentEvents: [
    { at: '2026-11-13T08:10:00Z', status: 'label_created', location: 'Warehouse', note: '' },
    { at: '2026-11-30T13:05:00Z', status: 'delivered', location: 'Front porch', note: '' },
  ],
  getCustomerHistory: [
    { at: '2026-03-02T10:00:00Z', kind: 'order', ref: 'ORD-1', summary: 'Delivered on time.' },
  ],
};

export interface RecordedPorts {
  readonly ports: AgentPorts;
  readonly published: unknown[];
  readonly stored: string[];
}

export interface PortData {
  readonly rows?: Readonly<Record<string, readonly JsonObject[]>>;
  readonly clauseKey?: string;
}

export function createRecordedPorts(data: PortData = {}): RecordedPorts {
  const rows = { ...ROWS, ...data.rows };
  const published: unknown[] = [];
  const stored: string[] = [];
  let current: CurrentSurface | null = null;
  const issuesOf = (
    issues: readonly { path: string; code: string; message: string }[],
  ): SurfaceIssue[] => issues.slice(0, 20).map((issue) => ({ ...issue }));

  const ports: AgentPorts = {
    caseData: {
      getCase: () => Promise.resolve(table(rows, 'getCase')),
      getOrder: () => Promise.resolve(table(rows, 'getOrder')),
      getShipmentEvents: () => Promise.resolve(table(rows, 'getShipmentEvents')),
      getCustomerHistory: () => Promise.resolve(table(rows, 'getCustomerHistory')),
    },
    datasets: {
      store: (input) => {
        stored.push(input.toolName);
        return Promise.resolve({
          datasetId: newId('dataset'),
          rowCount: input.rows.length,
          columns: input.columns,
          preview: input.rows.slice(0, READ_PREVIEW_MAX_ROWS),
        });
      },
    },
    policy: {
      getActiveVersion: () => Promise.resolve({ id: newId('policyVersion') }),
      searchPolicy: () =>
        Promise.resolve([
          {
            clauseId: newId('policyClause'),
            clauseKey: data.clauseKey ?? 'LD-1',
            title: 'Late delivery refund',
            text: 'Synthetic clause text.',
          },
        ]),
    },
    surface: {
      getCurrent: () => Promise.resolve(current),
      publish: (surface) => {
        published.push(surface);
        const result = catalog.validateSurface(surface);
        if (!result.ok) return Promise.resolve({ ok: false, issues: issuesOf(result.issues) });
        current = { surfaceId: result.value.surfaceId, rev: (current?.rev ?? -1) + 1 };
        return Promise.resolve({ ok: true, rev: current.rev });
      },
      patch: () =>
        Promise.resolve({
          ok: false,
          issues: [{ path: '', code: 'no_surface', message: 'No surface to patch' }],
        }),
    },
  };
  return { ports, published, stored };
}

function table(source: Readonly<Record<string, readonly JsonObject[]>>, tool: string) {
  const rows = [...(source[tool] ?? [])];
  const keys = Object.keys(rows[0] ?? {});
  return { columns: keys.map((key) => ({ key, label: key })), rows };
}

export interface RecordedHooks extends AgentHooks {
  readonly started: ToolStartEvent[];
  readonly finished: ToolFinishEvent[];
  readonly texts: string[];
  readonly steps: RunUsage[];
  readonly warnings: ModelWarningCode[][];
}

export function createRecordedHooks(
  decide?: (event: ToolStartEvent) => ToolDecision,
): RecordedHooks {
  const started: ToolStartEvent[] = [];
  const finished: ToolFinishEvent[] = [];
  const texts: string[] = [];
  const steps: RunUsage[] = [];
  const warnings: ModelWarningCode[][] = [];
  return {
    started,
    finished,
    texts,
    steps,
    warnings,
    onModelWarnings: (codes) => {
      warnings.push([...codes]);
    },
    onToolStarted: (event) => {
      started.push(event);
      return Promise.resolve(decide ? decide(event) : { allowed: true });
    },
    onToolFinished: (event) => {
      finished.push(event);
      return Promise.resolve();
    },
    onText: (text) => {
      texts.push(text);
      return Promise.resolve();
    },
    onStep: (usage) => {
      steps.push(usage);
      return Promise.resolve();
    },
  };
}
