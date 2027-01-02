'use client';

import type {
  ActionOffer,
  ActionRecord,
  ActionStatus,
  ApprovalStatus,
  Surface,
} from '@caselens/contracts';
import { useRef } from 'react';

import { isRejectedProposal, offerKeyOf } from '@/entities/session/rules';
import { isFinalAnswer } from '@/shared/api-client';
import { ACTION_LABELS, DENIAL_WORDS } from '@/shared/constants/action-words';
import { ROLE_WORDS } from '@/shared/constants/role-labels';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';
import { unbroken } from '@/shared/ui/unbroken';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

import { useSessionActions } from '../hooks/use-session-actions';
import { refusalOf } from '../utils/offer-refusal';
import { proposalIds, readingOrder } from '../utils/reading-order';
import { PartHeading } from './part-heading';
import { RequestsSkeleton, ServerCheckSkeleton } from './workspace-skeleton';

const STATUS_WORDS: Readonly<Record<ActionStatus, string>> = {
  executing: 'In progress',
  pending_approval: 'Waiting for approval',
  executed: 'Done',
  denied: 'Denied',
  rejected: 'Rejected',
  expired: 'Expired',
  failed: 'Failed, nothing changed',
};

const APPROVAL_WORDS: Readonly<Record<ApprovalStatus, string>> = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'rejected',
  expired: 'expired',
};

/** As the person reads the view; what is not on the screen comes last, as the server listed it. */
function inViewOrder(offers: readonly ActionOffer[], surface: Surface | null): ActionOffer[] {
  const order = readingOrder(surface);
  const place = ({ elementId }: ActionOffer) => {
    const at = order.indexOf(elementId);
    return at === -1 ? order.length : at;
  };
  return [...offers].sort((a, b) => place(a) - place(b));
}

const summaryOf = (item: ActionOffer | ActionRecord) =>
  item.summary ?? `${ACTION_LABELS[item.actionId]}: the server could not describe it`;

function OfferItem({ offer, refusal }: Readonly<{ offer: ActionOffer; refusal: string | null }>) {
  return (
    <li className="flex flex-col gap-0.5 py-2">
      <span className="font-semibold break-words">{unbroken(summaryOf(offer))}</span>
      <span className="break-words text-ink2">
        {refusal === null ? 'Can be sent' : unbroken(refusal)}
      </span>
      {offer.requiredRole === null || refusal !== null ? null : (
        <span className="text-ink2">Needs approval by {ROLE_WORDS[offer.requiredRole]}</span>
      )}
    </li>
  );
}

function RecordItem({
  record,
  rejecting,
  onReject,
}: Readonly<{
  record: ActionRecord;
  rejecting: boolean;
  onReject: (record: ActionRecord) => void;
}>) {
  const { approval } = record;
  const waiting = record.status === 'pending_approval';
  return (
    <li className="flex flex-col gap-0.5 py-2" data-status={record.status}>
      <span className="font-semibold break-words">{unbroken(summaryOf(record))}</span>
      <span>
        Status: <strong>{STATUS_WORDS[record.status]}</strong>
      </span>
      <span className="text-ink2">
        Requested by {record.requestedBy.name},{' '}
        <time dateTime={record.createdAt}>{formatUtcDateTime(record.createdAt)}</time>
      </span>
      {record.denialReason === null ? null : (
        <span className="text-ink2">Reason: {DENIAL_WORDS[record.denialReason]}</span>
      )}
      {record.decisionReason === null ? null : (
        <span className="break-words text-ink2">
          Rejected by the requester: {unbroken(record.decisionReason)}
        </span>
      )}
      {approval === null ? null : (
        <span className="text-ink2">
          Approval by {ROLE_WORDS[approval.requiredRole]}: {APPROVAL_WORDS[approval.status]}
          {approval.decidedBy === null ? null : ` (${approval.decidedBy.name})`}
        </span>
      )}
      {waiting && approval !== null ? (
        <span className="text-ink2">
          Waits until{' '}
          <time dateTime={approval.expiresAt}>{formatUtcDateTime(approval.expiresAt)}</time>
        </span>
      ) : null}
      {approval?.reason == null ? null : (
        <span className="break-words text-ink2">
          Approver&apos;s note: {unbroken(approval.reason)}
        </span>
      )}
      {waiting ? (
        <Button
          variant="outline"
          size="small"
          className="mt-1 self-start"
          pending={rejecting}
          pendingWords="Rejecting…"
          onClick={() => {
            onReject(record);
          }}
        >
          Reject this request
        </Button>
      ) : null}
    </li>
  );
}

/** A proposal a person rejected; no word here may say that it was requested. */
const RejectedItem = ({ record }: Readonly<{ record: ActionRecord }>) => (
  <li className="flex flex-col gap-0.5 py-2" data-status={record.status}>
    <span className="font-semibold break-words">{unbroken(summaryOf(record))}</span>
    <span className="break-words">
      Proposal rejected by <strong>{record.requestedBy.name}</strong>,{' '}
      <time dateTime={record.createdAt}>{formatUtcDateTime(record.createdAt)}</time>
    </span>
    {record.decisionReason === null ? null : (
      <span className="break-words whitespace-pre-line text-ink2">
        Reason: {unbroken(record.decisionReason)}
      </span>
    )}
  </li>
);

export interface ActionsPanelProps {
  readonly sessionId: string;
  /** The view on the screen, which gives the proposals their order and nothing else. */
  readonly surface: Surface | null;
  /** The offers the server has already answered in this view. */
  readonly answered: ReadonlySet<string>;
  /** The id of the waiting request whose rejection is on its way. */
  readonly rejectedRequest: string | null;
  /** Rejects a request waiting for approval; the server allows only its requester. */
  readonly onReject: (record: ActionRecord) => void;
}

/**
 * What the server says of each proposal, and the session's requests as it records them. No word of
 * the agent's surface is shown here, so a card the model wrote cannot pass for it.
 */
export function ActionsPanel({
  sessionId,
  surface,
  answered,
  rejectedRequest,
  onReject,
}: ActionsPanelProps) {
  const { data, error, isFetching, refetch } = useSessionActions(sessionId);
  const place = useRef<HTMLDivElement>(null);
  const isAnswered = (offer: ActionOffer) =>
    surface !== null && answered.has(offerKeyOf(surface, offer));
  const records = data?.actions ?? [];
  const rejected = records.filter(isRejectedProposal);
  const requests = records.filter((record) => !isRejectedProposal(record));
  const unread = error ? <p className="text-ink2">This could not be loaded.</p> : null;
  return (
    <div ref={place} tabIndex={-1} className={FOCUS_RING}>
      <PartHeading>Server check</PartHeading>
      {data !== undefined && error !== null ? (
        <RequestProblem
          error={error}
          retry={{
            missing: 'The server check could not be refreshed, so it may be out of date.',
            // A second fast click joins the request of the first.
            onRetry: isFinalAnswer(error)
              ? undefined
              : () => void refetch({ cancelRefetch: false }),
            kept: true,
            retrying: isFetching,
            focusAfter: place,
          }}
        />
      ) : null}
      {data === undefined ? (
        (unread ?? <ServerCheckSkeleton proposals={proposalIds(surface).length} />)
      ) : data.offers.length === 0 ? (
        <p className="text-ink2">No action is proposed.</p>
      ) : (
        <>
          <ul aria-label="Proposed actions" className="flex flex-col divide-y divide-line">
            {inViewOrder(data.offers, surface).map((offer) => (
              <OfferItem
                key={offer.elementId}
                offer={offer}
                refusal={refusalOf(offer, data.actions, isAnswered(offer))}
              />
            ))}
          </ul>
          <p className="text-label text-ink2">
            “Can be sent” means the server would accept the request now. It does not mean the action
            is right.
          </p>
        </>
      )}
      <PartHeading>Requests</PartHeading>
      {data === undefined ? (
        (unread ?? <RequestsSkeleton />)
      ) : requests.length === 0 ? (
        <p className="text-ink2">Nothing was requested yet.</p>
      ) : (
        <ul aria-label="Requests" className="flex flex-col divide-y divide-line">
          {requests.map((record) => (
            <RecordItem
              key={record.id}
              record={record}
              rejecting={record.id === rejectedRequest}
              onReject={onReject}
            />
          ))}
        </ul>
      )}
      {rejected.length === 0 ? null : (
        <>
          <PartHeading>Rejected proposals</PartHeading>
          <ul aria-label="Rejected proposals" className="flex flex-col divide-y divide-line">
            {rejected.map((record) => (
              <RejectedItem key={record.id} record={record} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
