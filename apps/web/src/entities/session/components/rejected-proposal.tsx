'use client';

import type { ActionRecord } from '@caselens/contracts';
import { catalogRegistry, createRegistry, type NodeProps, type Registry } from '@caselens/renderer';
import { createContext, useContext, useId } from 'react';

import { formatUtcDateTime } from '@/shared/utils/utc-time';
import { unbroken } from '@/shared/ui/unbroken';

import { rejectionShown, saysProposalRejected } from '../utils/find-rejection';
import { ReplyWarning } from './reply-warning';

export interface StoredRejections {
  readonly records: readonly ActionRecord[];
  /** The records may be older than the view, so a missing one proves nothing yet. */
  readonly loading: boolean;
  /** Whether a run that a person starts next is the first to be told of it. */
  readonly awaitsNextRun: (rejection: ActionRecord) => boolean;
}

export const StoredRejectionsContext = createContext<StoredRejections>({
  records: [],
  loading: false,
  awaitsNextRun: () => false,
});

/**
 * The margin of the renderer's author labels (`packages/renderer/src/components/authorship.tsx`),
 * which it does not export. The line is the one of a person's words in the activity pane.
 */
const PASSAGE =
  'flex flex-col gap-1 border-l-4 border-solid border-accent pl-3 @min-[600px]/surface:in-data-margin:pl-4 @min-[600px]/surface:in-data-margin:-ml-5 @min-[600px]/surface:in-data-margin:grid @min-[600px]/surface:in-data-margin:grid-cols-[0_minmax(0,1fr)] @min-[600px]/surface:in-data-margin:gap-x-0 @min-[600px]/surface:in-data-margin:content-start @min-[600px]/surface:in-data-margin:*:not-first:col-start-2';
const LABEL =
  'text-label font-semibold text-ink2 @min-[600px]/surface:in-data-margin:row-span-2 @min-[600px]/surface:in-data-margin:-ml-31 @min-[600px]/surface:in-data-margin:w-26 @min-[600px]/surface:in-data-margin:pr-3 @min-[600px]/surface:in-data-margin:text-right';

function RejectedProposal({
  elementId,
  record,
  tellsNextRun,
}: Readonly<{ elementId: string; record: ActionRecord; tellsNextRun: boolean }>) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className={PASSAGE}>
      <p id={labelId} data-author-label="" className={LABEL}>
        Decided by a person
      </p>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-case-title wrap-break-word text-ink">
            {unbroken(record.summary ?? '')}
          </p>
          <p className="text-label text-ink2">Proposal, described by the server</p>
        </div>
        <p className="text-body wrap-break-word text-ink">
          <strong className="font-semibold">Rejected by {unbroken(record.requestedBy.name)}</strong>
          ,{' '}
          <time dateTime={record.createdAt} className="inline-block">
            {formatUtcDateTime(record.createdAt)}
          </time>
          . Nothing was requested and nothing ran.
        </p>
        <div className="text-body">
          <p className="text-label font-semibold text-ink">Reason</p>
          <p className="wrap-break-word whitespace-pre-line text-ink2">
            {unbroken(record.decisionReason ?? '')}
          </p>
        </div>
        <ReplyWarning elementId={elementId} />
        {tellsNextRun ? (
          <p className="text-body text-ink2">
            The agent is told about this when you start the next run.
          </p>
        ) : null}
      </div>
    </div>
  );
}

const TEXT = 'Text@1';
const plainText = catalogRegistry.get(TEXT);

const textOf = (props: unknown): string =>
  typeof props === 'object' && props !== null && 'text' in props && typeof props.text === 'string'
    ? props.text
    : '';

/** A text of the view. One that says a proposal was rejected is never shown as the agent's. */
function TextOrRejection(node: NodeProps<unknown>) {
  const { records, loading, awaitsNextRun } = useContext(StoredRejectionsContext);
  const text = textOf(node.props);
  if (plainText === undefined) return null;
  if (!saysProposalRejected(text)) return <plainText.Component {...node} />;
  const record = rejectionShown(node.id, text, records);
  if (record !== null) {
    return (
      <RejectedProposal elementId={node.id} record={record} tellsNextRun={awaitsNextRun(record)} />
    );
  }
  return (
    <p className="text-body text-ink2" aria-busy={loading}>
      {loading
        ? 'Loading a decision…'
        : 'A decision belongs here, but the record of it could not be read.'}
    </p>
  );
}

const APPROVAL_CARD = 'ApprovalCard@1';
const approvalCard = catalogRegistry.get(APPROVAL_CARD);

/** The renderer's card; its request may have been rejected or expired under an older reply. */
function CardWithReplyWarning(node: NodeProps<unknown>) {
  if (approvalCard === undefined) return null;
  return (
    <div className="flex flex-col gap-3">
      <approvalCard.Component {...node} />
      <ReplyWarning elementId={node.id} />
    </div>
  );
}

/**
 * The renderer's components, with a rejected proposal shown as a person's decision and a warning
 * where a reply may still promise what was decided against.
 */
export const caseViewRegistry: Registry = createRegistry([
  ...catalogRegistry,
  ...(plainText === undefined
    ? []
    : [[TEXT, { def: plainText.def, Component: TextOrRejection }] as const]),
  ...(approvalCard === undefined
    ? []
    : [[APPROVAL_CARD, { def: approvalCard.def, Component: CardWithReplyWarning }] as const]),
]);
