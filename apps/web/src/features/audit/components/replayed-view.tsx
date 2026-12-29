'use client';

import type { ActionOffer, ActionRecord, ActionRef, LogEntry } from '@caselens/contracts';
import { SurfaceRenderer, type RendererHost } from '@caselens/renderer';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { findPolicyClause } from '@/entities/policy';
import { StoredRejectionsContext, caseViewRegistry, loadDatasetPage } from '@/entities/session';
import { SURFACE_CAPTIONS, canonicalJson } from '@/entities/session/rules';

import { surfaceAt } from '../utils/surface-at';

const NO_LINK_HOSTS: ReadonlySet<string> = new Set();

export type Summarized = Pick<ActionRecord | ActionOffer, 'actionId' | 'args' | 'summary'>;

export interface ReplayedViewProps {
  readonly sessionId: string;
  readonly entries: readonly LogEntry[];
  readonly seq: number;
  /** The actions the server knows of in this case, for the effect summaries it wrote. */
  readonly actions: readonly Summarized[];
  /** The stored actions alone, which prove that a person rejected a proposal. */
  readonly records: readonly ActionRecord[];
  /** The id of the sentence that says why nothing in the view works. */
  readonly reasonId: string;
}

/** The case view as the person saw it after event `seq`. Nothing in it can be used. */
export function ReplayedView({
  sessionId,
  entries,
  seq,
  actions,
  records,
  reasonId,
}: ReplayedViewProps) {
  const rejections = useMemo(
    () => ({ records, loading: false, awaitsNextRun: () => false }),
    [records],
  );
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
    return <p className="text-body text-ink2">There was no case view yet at this step.</p>;
  }
  if (surface.kind === 'unknown') {
    return (
      <p className="text-body text-ink2">
        The case view at this step cannot be rebuilt: a part of the log is missing.
      </p>
    );
  }
  const caption = SURFACE_CAPTIONS[surface.origin];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body text-ink2" data-testid="case-view-caption">
        {caption === null ? 'It is read-only here.' : `${caption} It is read-only here.`}
      </p>
      <fieldset
        disabled
        aria-label="Case view at this step"
        aria-describedby={reasonId}
        className="min-w-0 border-[1.5px] border-dashed border-field p-4 [&_:is(button,input,select,textarea)]:cursor-not-allowed [&_:is(button,input,select,textarea)]:text-muted"
      >
        <StoredRejectionsContext value={rejections}>
          <SurfaceRenderer
            key={seq}
            store={surface.store}
            host={host}
            registry={caseViewRegistry}
          />
        </StoredRejectionsContext>
      </fieldset>
    </div>
  );
}
