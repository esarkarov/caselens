'use client';

import type { ApprovalDecisionRequest, ApprovalItem } from '@caselens/contracts';
import { useEffect, useId, useRef, useState } from 'react';

import { ApiError } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Modal, ModalCancel } from '@/shared/ui/modal';
import { Notice } from '@/shared/ui/notice';
import { ReasonDialog } from '@/shared/ui/reason-dialog';
import { RequestProblem } from '@/shared/ui/request-problem';

import { describeDecision, toneOfDecision } from '../decision-outcome';
import { isRefused, usePendingApprovals } from '../queries';
import { refundRequestOf } from '../refund-request';
import { useApprovalDecision, type DecisionNotice } from '../use-approval-decision';
import { ApprovalRow } from './approval-row';

interface Asked {
  readonly decision: ApprovalDecisionRequest['decision'];
  readonly item: ApprovalItem;
  readonly approvalId: string;
}

/** Why a listed request takes no decision, or null; the server decides in any case. */
function closedReason(
  { action }: ApprovalItem,
  settled: ReadonlySet<string>,
  now: number,
): string | null {
  const { approval } = action;
  if (approval === null) return 'This request has no approval to decide.';
  if (settled.has(approval.id)) return 'The server already answered for this request.';
  if (approval.status === 'expired' || Date.parse(approval.expiresAt) <= now) {
    return 'Expired. It can no longer be decided.';
  }
  return approval.status === 'pending' && action.status === 'pending_approval'
    ? null
    : 'Already decided.';
}

const waitingText = (count: number): string => {
  if (count === 0) return 'No request is waiting for a decision.';
  return count === 1
    ? '1 request is waiting for a decision.'
    : `${String(count)} requests are waiting for a decision.`;
};

const askToApprove = ({ action }: ApprovalItem): string => {
  const refund = refundRequestOf(action);
  const effect =
    refund === null ? (action.summary ?? '') : `Refund ${refund.amount} on order ${refund.orderId}`;
  return `${effect}. The server runs it as soon as you approve.`;
};

const askToReject = ({ action }: ApprovalItem): string =>
  `${action.summary ?? 'This request'}. Say why you reject it. Nothing runs, and the requester sees your reason.`;

const noticeOf = ({ id, outcome, item }: DecisionNotice) => ({
  id,
  tone: toneOfDecision(outcome),
  text: [describeDecision(outcome), item.action.summary].filter(Boolean).join(' '),
});

export function ApprovalQueue() {
  const queue = usePendingApprovals();
  const { notice, sending, settled, decide } = useApprovalDecision();
  const [asked, setAsked] = useState<Asked | null>(null);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef<HTMLElement | null>(null);

  // A row that leaves the queue takes the focus inside it along; the heading takes it over.
  useEffect(() => {
    if (focused.current?.isConnected !== false) return;
    focused.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  });

  if (queue.error instanceof ApiError && queue.error.status === 403) {
    return (
      <p role="alert" className="text-body">
        Approvals are not available for your role. Tier 2 agents and managers decide them.
      </p>
    );
  }
  if (queue.error && (isRefused(queue.error) || !queue.data)) {
    return <RequestProblem error={queue.error} />;
  }
  if (!queue.data) return <p className="text-body text-ink2">Loading approvals…</p>;

  // The time of the last read: each poll moves it on, so an expired row loses its controls.
  const now = Math.max(queue.dataUpdatedAt, queue.errorUpdatedAt);
  const rows = queue.data.items.map((item) => ({
    item,
    closed: closedReason(item, settled, now),
  }));

  const ask = (decision: Asked['decision'], item: ApprovalItem) => {
    const approvalId = item.action.approval?.id;
    if (approvalId !== undefined) setAsked({ decision, item, approvalId });
  };
  const confirm = (request: ApprovalDecisionRequest) => {
    if (asked === null) return;
    setAsked(null);
    void decide(asked.item, asked.approvalId, request);
  };
  const dismissal = {
    onDismiss: () => {
      setAsked(null);
    },
    focusAfterDismiss: (opener: HTMLElement | null) => {
      (opener?.isConnected ? opener : heading.current)?.focus();
    },
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <Notice label="Decision result" notice={notice && noticeOf(notice)} />
      <h2
        id={headingId}
        ref={heading}
        tabIndex={-1}
        className={`text-view-heading ${FOCUS_RING_ANY}`}
      >
        Waiting for a decision
      </h2>
      <p role="status" aria-label="Queue" className="text-body text-ink2">
        {waitingText(rows.filter((row) => row.closed === null).length)}
        {queue.data.nextCursor === null
          ? null
          : ' Only the oldest are listed; the next ones follow as these are decided.'}
      </p>
      {queue.error ? (
        <p role="alert" className="text-body">
          The queue could not be refreshed, so this list may be out of date.
        </p>
      ) : null}
      {rows.length === 0 ? null : (
        <ul
          aria-label="Pending approvals"
          className="flex flex-col divide-y divide-line"
          onFocus={(event) => {
            focused.current = event.target;
          }}
          onBlur={() => {
            focused.current = null;
          }}
        >
          {rows.map(({ item, closed }) => (
            <ApprovalRow
              key={item.action.id}
              item={item}
              closed={closed}
              sending={sending}
              onApprove={() => {
                ask('approve', item);
              }}
              onReject={() => {
                ask('reject', item);
              }}
            />
          ))}
        </ul>
      )}
      <Modal
        open={asked?.decision === 'approve'}
        title="Approve this request"
        description={asked === null ? '' : askToApprove(asked.item)}
        {...dismissal}
      >
        <div className="flex flex-wrap gap-2">
          {/* First, so that it takes focus: a held Enter key must not confirm. */}
          <ModalCancel />
          <Button
            onClick={() => {
              confirm({ decision: 'approve' });
            }}
          >
            Approve request
          </Button>
        </div>
      </Modal>
      <ReasonDialog
        open={asked?.decision === 'reject'}
        title="Reject this request"
        description={asked === null ? '' : askToReject(asked.item)}
        confirmLabel="Reject request"
        onConfirm={(reason) => {
          confirm({ decision: 'reject', reason });
        }}
        {...dismissal}
      />
    </section>
  );
}
