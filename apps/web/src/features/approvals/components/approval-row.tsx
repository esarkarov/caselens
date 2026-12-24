'use client';

import type { ApprovalItem } from '@caselens/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { ACTION_LABELS } from '@/shared/lib/action-words';
import { formatUtcDateTime } from '@/shared/lib/utc-time';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { refundRequestOf } from '../refund-request';

const Time = ({ at }: Readonly<{ at: string }>) => (
  <time dateTime={at}>{formatUtcDateTime(at)}</time>
);

const Fact = ({ label, children }: Readonly<{ label: string; children: ReactNode }>) => (
  <div>
    <dt className="text-label text-muted">{label}</dt>
    <dd className="font-medium">{children}</dd>
  </div>
);

export interface ApprovalRowProps {
  readonly item: ApprovalItem;
  /** Why the row takes no decision, or null while it does. */
  readonly closed: string | null;
  readonly sending: boolean;
  readonly onApprove: () => void;
  readonly onReject: () => void;
}

/** One request as the server stored it. Text the agent wrote, such as a card title, is not here. */
export function ApprovalRow({ item, closed, sending, onApprove, onReject }: ApprovalRowProps) {
  const { action } = item;
  const refund = refundRequestOf(action);
  const label = ACTION_LABELS[action.actionId];
  const name = action.summary ?? `${label} for ${item.caseRef}`;
  return (
    <li className="flex flex-col gap-3 py-4 text-body">
      <p className="text-passage-heading">
        {action.summary ?? `${label}: the server could not describe it, so it cannot be approved`}
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Fact label="Case">
          <Link className={`text-accent underline ${FOCUS_RING}`} href={`/cases/${item.caseId}`}>
            {item.caseRef}
          </Link>
        </Fact>
        <Fact label="Action">{label}</Fact>
        <Fact label="Order">{refund?.orderId ?? 'None'}</Fact>
        <Fact label="Amount">{refund?.amount ?? 'None'}</Fact>
        <Fact label="Requested by">{action.requestedBy.name}</Fact>
        <Fact label="Requested">
          <Time at={action.createdAt} />
        </Fact>
        <Fact label="Expires">
          {action.approval === null ? 'Unknown' : <Time at={action.approval.expiresAt} />}
        </Fact>
      </dl>
      {closed === null ? (
        <div className="flex flex-wrap gap-2">
          <Button
            aria-label={`Approve: ${name}`}
            disabled={sending || action.summary === null}
            onClick={onApprove}
          >
            Approve
          </Button>
          <Button
            variant="outline"
            aria-label={`Reject: ${name}`}
            disabled={sending}
            onClick={onReject}
          >
            Reject
          </Button>
        </div>
      ) : (
        <p className="text-ink2">{closed}</p>
      )}
    </li>
  );
}
