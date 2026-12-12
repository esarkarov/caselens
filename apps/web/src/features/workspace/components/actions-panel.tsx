'use client';

import type {
  ActionId,
  ActionOffer,
  ActionRecord,
  ActionStatus,
  ApprovalStatus,
  Role,
} from '@caselens/contracts';
import { useEffect, useId, useRef } from 'react';

import { Button } from '@/shared/ui/button';

import { useSessionActions } from '../action-queries';
import { BLOCK_WORDS, DENIAL_WORDS, describeOutcome, toneOf, type Tone } from '../command-outcome';
import type { CommandNotice } from '../use-workspace-commands';

const ACTION_LABELS: Readonly<Record<ActionId, string>> = {
  issueRefund: 'Refund',
  sendReply: 'Reply to the customer',
  escalateCase: 'Escalation',
  addNote: 'Internal note',
};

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

const ROLE_WORDS: Readonly<Record<Role, string>> = {
  tier1: 'a tier 1 agent',
  tier2: 'a tier 2 agent',
  manager: 'a manager',
  admin: 'an administrator',
};

const TONES: Readonly<Record<Tone, string>> = {
  success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  progress: 'border-sky-300 bg-sky-50 text-sky-950',
  problem: 'border-amber-300 bg-amber-50 text-amber-950',
};

const summaryOf = (item: ActionOffer | ActionRecord) =>
  item.summary ?? `${ACTION_LABELS[item.actionId]}: the server could not describe it`;

function OfferItem({ offer }: Readonly<{ offer: ActionOffer }>) {
  return (
    <li className="flex flex-col gap-1 py-2">
      <span className="font-medium">{summaryOf(offer)}</span>
      <span className="text-slate-700">
        {offer.blocked === null
          ? offer.requiredRole === null
            ? 'Can be sent from its card'
            : `Can be sent from its card; needs approval by ${ROLE_WORDS[offer.requiredRole]}`
          : `Not available: ${BLOCK_WORDS[offer.blocked]}`}
      </span>
    </li>
  );
}

function RecordItem({
  record,
  onReject,
}: Readonly<{ record: ActionRecord; onReject: (record: ActionRecord) => void }>) {
  const { approval } = record;
  return (
    <li className="flex flex-col gap-1 py-2" data-status={record.status}>
      <span className="font-medium">{summaryOf(record)}</span>
      <span>
        Status: <strong>{STATUS_WORDS[record.status]}</strong>
      </span>
      <span className="text-slate-700">Requested by {record.requestedBy.name}</span>
      {record.denialReason === null ? null : (
        <span className="text-slate-700">Reason: {DENIAL_WORDS[record.denialReason]}</span>
      )}
      {record.decisionReason === null ? null : (
        <span className="break-words text-slate-700">
          Rejected by the requester: {record.decisionReason}
        </span>
      )}
      {approval === null ? null : (
        <span className="text-slate-700">
          Approval by {ROLE_WORDS[approval.requiredRole]}: {APPROVAL_WORDS[approval.status]}
          {approval.decidedBy === null ? null : ` (${approval.decidedBy.name})`}
        </span>
      )}
      {approval?.reason == null ? null : (
        <span className="break-words text-slate-700">Approver&apos;s note: {approval.reason}</span>
      )}
      {record.status === 'pending_approval' ? (
        <Button
          variant="secondary"
          className="self-start"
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

export interface ActionsPanelProps {
  readonly sessionId: string;
  readonly notice: CommandNotice | null;
  readonly retryable: boolean;
  readonly sending: boolean;
  readonly onRetry: () => void;
  /** Rejects a request waiting for approval; the server allows only its requester. */
  readonly onReject: (record: ActionRecord) => void;
}

/**
 * The session's actions as the server records them. Nothing on the agent's surface feeds it,
 * so a card the model wrote cannot pass for it.
 */
export function ActionsPanel({
  sessionId,
  notice,
  retryable,
  sending,
  onRetry,
  onReject,
}: ActionsPanelProps) {
  const actions = useSessionActions(sessionId);
  const headingId = useId();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const noticeId = notice?.id;

  useEffect(() => {
    if (noticeId !== undefined) noticeRef.current?.focus();
  }, [noticeId]);

  const data = actions.data;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 text-sm">
      <h2 id={headingId} className="text-lg font-semibold">
        Actions
      </h2>
      <p className="text-slate-700">Recorded by the server, outside the agent&apos;s case view.</p>
      <p
        ref={noticeRef}
        tabIndex={-1}
        role="status"
        aria-label="Action result"
        className={
          notice === null
            ? 'sr-only'
            : `rounded-md border p-3 focus:outline-2 focus:outline-offset-2 focus:outline-teal-800 ${TONES[toneOf(notice.outcome)]}`
        }
      >
        {notice === null ? null : describeOutcome(notice.outcome)}
      </p>
      {retryable ? (
        <Button variant="secondary" className="self-start" disabled={sending} onClick={onRetry}>
          Retry the request
        </Button>
      ) : null}
      {data === undefined ? (
        <p className="text-slate-700">
          {actions.error ? 'The actions could not be loaded.' : 'Loading the actions…'}
        </p>
      ) : (
        <>
          <h3 className="font-semibold">Proposed in the case view</h3>
          {data.offers.length === 0 ? (
            <p className="text-slate-700">No action is proposed.</p>
          ) : (
            <ul aria-label="Proposed actions" className="flex flex-col divide-y divide-slate-200">
              {data.offers.map((offer) => (
                <OfferItem key={offer.elementId} offer={offer} />
              ))}
            </ul>
          )}
          <h3 className="font-semibold">Requests</h3>
          {data.actions.length === 0 ? (
            <p className="text-slate-700">Nothing was requested yet.</p>
          ) : (
            <ul aria-label="Requests" className="flex flex-col divide-y divide-slate-200">
              {data.actions.map((record) => (
                <RecordItem key={record.id} record={record} onReject={onReject} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
