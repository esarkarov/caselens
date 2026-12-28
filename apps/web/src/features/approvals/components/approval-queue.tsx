'use client';

import type {
  ApprovalDecisionRequest,
  ApprovalItem,
  ApprovalStatus,
  ListApprovalsResponse,
} from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

import { policiesQuery } from '@/entities/policy';
import { ApiError } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { FIELD } from '@/shared/ui/field';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Modal, ModalCancel } from '@/shared/ui/modal';
import { Notice } from '@/shared/ui/notice';
import { ReasonDialog } from '@/shared/ui/reason-dialog';
import { RequestProblem } from '@/shared/ui/request-problem';
import { TabList } from '@/shared/ui/tab-list';

import { isRefused } from '../api/approvals';
import { useApprovalDecision, type DecisionNotice } from '../hooks/use-approval-decision';
import { useApprovals } from '../hooks/use-approvals';
import { standingOf, type Person } from '../utils/decision-standing';
import { decisionWords } from '../utils/decision-words';
import { describeDecision, describeTypedReason, toneOfDecision } from '../utils/explain-decision';
import { QUEUE_TABS, tabAddress, tabOf } from '../utils/queue-tabs';
import { ApprovalCard } from './approval-card';
import { DecisionPanel } from './decision-panel';

const TABS = QUEUE_TABS.map(({ status, label }) => ({ key: status, label }));

interface Asked {
  readonly decision: ApprovalDecisionRequest['decision'];
  readonly item: ApprovalItem;
  readonly approvalId: string;
}

const noticeOf = ({ id, outcome, item }: DecisionNotice) => ({
  id,
  tone: toneOfDecision(outcome),
  text: [describeDecision(outcome), item.action.summary].filter(Boolean).join(' '),
});

/** The reason of a rejection that failed or may have, because its dialog is closed by then. */
function TypedReason({ notice }: Readonly<{ notice: DecisionNotice | null }>) {
  const words = notice === null ? null : describeTypedReason(notice.outcome);
  const reason = notice?.typedReason ?? null;
  if (words === null || reason === null) return null;
  return (
    <label className="flex max-w-xl flex-col gap-1 text-label font-semibold">
      {words}
      <textarea readOnly rows={2} value={reason} className={`font-normal ${FIELD}`} />
    </label>
  );
}

/**
 * The soonest expiry first, which only a whole list can say; of a first page, the server's order
 * stays.
 */
function inOrder(status: ApprovalStatus, { items, nextCursor }: ListApprovalsResponse) {
  if (status !== 'pending' || nextCursor !== null) return items;
  const expiry = ({ action }: ApprovalItem) => Date.parse(action.approval?.expiresAt ?? '') || 0;
  return [...items].sort((a, b) => expiry(a) - expiry(b));
}

function waitingText(count: number, whole: boolean): string {
  const waiting =
    count === 0
      ? 'No request is waiting for a decision.'
      : count === 1
        ? '1 request is waiting for a decision.'
        : `${String(count)} requests are waiting for a decision.`;
  return whole
    ? waiting
    : `${waiting} Only the oldest are listed; the next ones follow as these are decided.`;
}

function settledText(count: number, whole: boolean): string {
  const listed = count === 1 ? '1 request.' : `${String(count)} requests, the oldest first.`;
  return whole ? listed : `${listed} Only the oldest are listed.`;
}

/** The shape of one request, so that the page keeps its place when the answer comes. */
const LoadingCard = () => (
  <div className="flex flex-col gap-3 py-8.5">
    <p className="text-body text-ink2">Loading requests…</p>
    <div aria-hidden="true" className="flex flex-col gap-4">
      <div className="h-14 w-56 max-w-full bg-line" />
      <div className="h-5 w-96 max-w-full bg-line" />
      <div className="h-20 w-full max-w-2xl bg-line" />
      <div className="h-11 w-full max-w-2xl bg-line" />
    </div>
  </div>
);

export interface ApprovalQueueProps {
  /** Who is signed in, or undefined until the server says. */
  readonly person: Person | undefined;
  /** Set when the server could not say who is signed in. */
  readonly personProblem: { readonly error: unknown; readonly onRetry: () => void } | null;
}

export function ApprovalQueue({ person, personProblem }: ApprovalQueueProps) {
  const router = useRouter();
  const { status, list, empty } = tabOf(useSearchParams().get('status'));
  const tabsId = useId();
  const tabId = (of: ApprovalStatus) => `${tabsId}-${of}`;
  const queue = useApprovals(status);
  const policies = useQuery(policiesQuery());
  const { notice, sending, settled, decide } = useApprovalDecision();
  const [asked, setAsked] = useState<Asked | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);

  // A request that leaves the list takes the focus inside it along; the panel takes it over.
  useEffect(() => {
    if (focused.current?.isConnected !== false) return;
    focused.current = null;
    if (document.activeElement === document.body) panel.current?.focus();
  });

  if (queue.error instanceof ApiError && queue.error.status === 403) {
    return (
      <div className="flex flex-col gap-5">
        <p role="alert" className="text-body">
          Approvals are not available for your role. Tier 2 agents and managers decide them.
        </p>
        <TypedReason notice={notice} />
      </div>
    );
  }
  if (isRefused(queue.error)) return <RequestProblem error={queue.error} />;

  // The time of the last read: each poll moves it on, so an expired request loses its controls.
  const now = Math.max(queue.dataUpdatedAt, queue.errorUpdatedAt);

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
      (opener?.isConnected ? opener : panel.current)?.focus();
    },
  };
  const words = asked === null ? null : decisionWords(asked.item);
  // Decided elsewhere or expired while the reason is being typed.
  const left =
    asked !== null &&
    status === 'pending' &&
    queue.data?.nextCursor === null &&
    !queue.data.items.some(({ action }) => action.approval?.id === asked.approvalId);

  const content = () => {
    const problem =
      personProblem ??
      (queue.error ? { error: queue.error, onRetry: () => void queue.refetch() } : null);
    if (problem !== null && (queue.data === undefined || person === undefined)) {
      return (
        <RequestProblem
          error={problem.error}
          retry={{ missing: 'The requests could not be loaded.', onRetry: problem.onRetry }}
        />
      );
    }
    // The limits come first too, or their sentence would move the rest of a card.
    if (queue.data === undefined || person === undefined || policies.isPending) {
      return <LoadingCard />;
    }

    const whole = queue.data.nextCursor === null;
    const rows = inOrder(status, queue.data).map((item) => ({
      item,
      standing: standingOf(item, person, settled, now),
    }));
    const open = rows.filter(({ standing }) => standing.kind !== 'closed').length;
    return (
      <>
        {queue.error ? (
          <RequestProblem
            error={queue.error}
            retry={{
              missing: 'The queue could not be refreshed, so this list may be out of date.',
              onRetry: () => void queue.refetch(),
            }}
          />
        ) : null}
        <p
          role="status"
          aria-label="Queue"
          className={rows.length === 0 ? 'max-w-[52ch] pt-4 text-lead' : 'text-body text-ink2'}
        >
          {rows.length === 0
            ? empty
            : status === 'pending'
              ? waitingText(open, whole)
              : settledText(rows.length, whole)}
        </p>
        {rows.length === 0 ? null : (
          <ul
            aria-label={list}
            className="flex flex-col divide-y divide-line"
            onFocus={(event) => {
              focused.current = event.target;
            }}
            onBlur={() => {
              focused.current = null;
            }}
          >
            {rows.map(({ item, standing }) => {
              const approvalId = item.action.approval?.id;
              const ask = (decision: Asked['decision']) => () => {
                if (approvalId !== undefined) setAsked({ decision, item, approvalId });
              };
              return (
                <ApprovalCard key={item.action.id} item={item} policies={policies.data?.items}>
                  {status === 'pending' ? (
                    <DecisionPanel
                      item={item}
                      standing={standing}
                      sending={
                        sending !== null && sending.approvalId === approvalId
                          ? sending.decision
                          : null
                      }
                      busy={sending !== null}
                      onApprove={ask('approve')}
                      onReject={ask('reject')}
                    />
                  ) : null}
                </ApprovalCard>
              );
            })}
          </ul>
        )}
      </>
    );
  };

  return (
    <>
      <div className="flex flex-col gap-5">
        <TabList
          label="Requests by status"
          tabs={TABS}
          selected={status}
          panelId={() => `${tabsId}-panel`}
          tabId={tabId}
          onSelect={(next) => {
            router.push(tabAddress(next), { scroll: false });
          }}
        />
        <Notice label="Decision result" notice={notice && noticeOf(notice)} />
        <TypedReason notice={notice} />
        <div
          ref={panel}
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={tabId(status)}
          tabIndex={0}
          className={FOCUS_RING_ANY}
        >
          {content()}
        </div>
      </div>
      <Modal
        open={asked?.decision === 'approve'}
        title={words?.approveTitle ?? ''}
        description={words?.approveText ?? ''}
        {...dismissal}
      >
        <div className="flex flex-wrap justify-end gap-2.5">
          {/* First, so that it takes focus: a held Enter key must not confirm. */}
          <ModalCancel />
          <Button
            onClick={() => {
              confirm({ decision: 'approve' });
            }}
          >
            {words?.approve}
          </Button>
        </div>
      </Modal>
      <ReasonDialog
        open={asked?.decision === 'reject'}
        title={words?.rejectTitle ?? ''}
        description={words?.rejectText ?? ''}
        confirmLabel={words?.reject ?? ''}
        ended={left ? 'This request is no longer waiting for a decision.' : null}
        onConfirm={(reason) => {
          confirm({ decision: 'reject', reason });
        }}
        {...dismissal}
      />
    </>
  );
}
