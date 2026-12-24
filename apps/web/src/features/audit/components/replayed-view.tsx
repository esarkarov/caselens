'use client';

import type { ActionOffer, ActionRecord, ActionRef, LogEntry } from '@caselens/contracts';
import { SurfaceRenderer, type RendererHost } from '@caselens/renderer';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { findPolicyClause } from '@/features/policies';
import { SURFACE_CAPTIONS, canonicalJson, loadDatasetPage } from '@/features/workspace';

import { surfaceAt } from '../surface-at';

const NO_LINK_HOSTS: ReadonlySet<string> = new Set();

export type Summarized = Pick<ActionRecord | ActionOffer, 'actionId' | 'args' | 'summary'>;

export interface ReplayedViewProps {
  readonly sessionId: string;
  readonly entries: readonly LogEntry[];
  readonly seq: number;
  /** The actions the server knows of in this case, for the effect summaries it wrote. */
  readonly actions: readonly Summarized[];
}

/** The case view as the person saw it after event `seq`. Nothing in it can be used. */
export function ReplayedView({ sessionId, entries, seq, actions }: ReplayedViewProps) {
  const client = useQueryClient();
  const surface = useMemo(() => surfaceAt(entries, seq), [entries, seq]);
  const host = useMemo<RendererHost>(
    () => ({
      dispatch: () => undefined,
      loadDatasetPage: (datasetId, cursor, limit) =>
        loadDatasetPage(client, sessionId, datasetId, cursor, limit),
      resolvePolicyClause: (clauseId) => findPolicyClause(client, clauseId),
      describeAction: (action: ActionRef) => {
        const args = canonicalJson(action.args);
        const known = actions.find(
          (candidate) =>
            candidate.actionId === action.actionId && canonicalJson(candidate.args) === args,
        );
        return Promise.resolve(known?.summary ?? null);
      },
      allowedLinkHosts: NO_LINK_HOSTS,
      onUnsupported: () => undefined,
    }),
    [client, sessionId, actions],
  );

  if (surface.kind === 'none') {
    return <p className="text-sm text-slate-700">There was no case view yet at this step.</p>;
  }
  if (surface.kind === 'unknown') {
    return (
      <p className="text-sm text-slate-700">
        The case view at this step cannot be rebuilt: a part of the log is missing.
      </p>
    );
  }
  const caption = SURFACE_CAPTIONS[surface.origin];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-700" data-testid="case-view-caption">
        {caption === null ? 'It is read-only here.' : `${caption} It is read-only here.`}
      </p>
      <fieldset
        disabled
        aria-label="Case view at this step"
        className="min-w-0 rounded-lg border border-dashed border-slate-400 p-4"
      >
        <SurfaceRenderer key={seq} store={surface.store} host={host} />
      </fieldset>
    </div>
  );
}
