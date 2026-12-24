'use client';

import type { Interaction } from '@caselens/contracts';
import {
  SurfaceRenderer,
  createSurfaceStore,
  type RendererHost,
  type UnsupportedReport,
} from '@caselens/renderer';
import { useMemo, useState } from 'react';

import {
  GALLERY_SURFACE,
  stubDescribeAction,
  stubLoadDatasetPage,
  stubResolvePolicyClause,
} from './fixture';

type LogEntry =
  | { readonly kind: 'interaction'; readonly value: Interaction }
  | { readonly kind: 'unsupported'; readonly value: UnsupportedReport };

export function ComponentGallery() {
  const [store] = useState(() => createSurfaceStore(GALLERY_SURFACE));
  const [log, setLog] = useState<readonly LogEntry[]>([]);
  const host = useMemo<RendererHost>(
    () => ({
      dispatch: (value) => {
        setLog((entries) => [...entries, { kind: 'interaction', value }]);
      },
      loadDatasetPage: stubLoadDatasetPage,
      resolvePolicyClause: stubResolvePolicyClause,
      describeAction: stubDescribeAction,
      allowedLinkHosts: new Set(['help.example.test']),
      onUnsupported: (value) => {
        setLog((entries) => [...entries, { kind: 'unsupported', value }]);
      },
    }),
    [],
  );

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0">
        <SurfaceRenderer store={store} host={host} />
      </div>
      <aside aria-labelledby="interaction-log" className="flex flex-col gap-3">
        <h2 id="interaction-log" className="text-view-heading">
          Interaction log
        </h2>
        <p className="text-body text-ink2">
          Events the renderer passed to <code>dispatch</code> or <code>onUnsupported</code>. Nothing
          leaves the browser.
        </p>
        <ol aria-label="Logged events" className="flex flex-col gap-2">
          {log.map((entry, index) => (
            <li key={index} className="rounded-control border border-line bg-pane p-2">
              <pre className="font-mono text-detail break-all whitespace-pre-wrap">
                {entry.kind === 'interaction'
                  ? `${entry.value.route} · ${entry.value.elementId}.${entry.value.event}\n${JSON.stringify(entry.value.payload)}`
                  : `unsupported · ${entry.value.elementId} (${entry.value.type}@${String(entry.value.v)}): ${entry.value.reason}`}
              </pre>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
