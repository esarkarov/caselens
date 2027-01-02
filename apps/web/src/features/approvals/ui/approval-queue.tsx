'use client';

import type { ApprovalDecisionRequest, ApprovalStatus } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { LockKeyhole } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

import { policiesQuery } from '@/entities/policy';
import { ApiError } from '@/shared/api-client';
import { FIELD } from '@/shared/ui/field';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Message } from '@/shared/ui/message';
import { Notice } from '@/shared/ui/notice';
import { RequestProblem } from '@/shared/ui/request-problem';
import { TabList } from '@/shared/ui/tab-list';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import { isRefused } from '../api/approvals';
import {
  useApprovalDecision,
  type DecisionNotice,
  type SentDecision,
} from '../hooks/use-approval-decision';
import { useApprovals } from '../hooks/use-approvals';
import type { AskedDecision } from '../models/asked-decision';
import type { DecisionOutcome } from '../models/decision-outcome';
import type { SignedInPerson } from '../models/signed-in-person';
import { describeDecision, describeTypedReason, toneOfDecision } from '../utils/explain-decision';
import { QUEUE_TABS, tabAddress, tabOf } from '../utils/queue-tabs';
import { DecisionDialogs } from './decision-dialogs';
import { RequestList, type LoadProblem } from './request-list';

const TABS = QUEUE_TABS.map(({ status, label }) => ({ key: status, label }));

const noticeOf = ({ id, outcome, item }: DecisionNotice, sending: SentDecision | null) => {
  const text = (of: DecisionOutcome) =>
    [describeDecision(of), item.action.summary].filter(Boolean).join(' ');
  return {
    id,
    tone: toneOfDecision(outcome),
    text: text(outcome),
    roomFor:
      outcome.kind === 'sending'
        ? titleAndDetail(text({ kind: sending?.decision === 'reject' ? 'rejected' : 'executed' }))
            .detail
        : undefined,
  };
};

/** The height of the tabs, as in `approvals-loading.tsx`, so that every message stands alike. */
const TabsSpace = () => <div aria-hidden="true" className="h-11.25" />;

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

export interface ApprovalQueueProps {
  /** Who is signed in, or undefined until the server says. */
  readonly person: SignedInPerson | undefined;
  /** Set when the server could not say who is signed in. */
  readonly personProblem: LoadProblem | null;
}

export function ApprovalQueue({ person, personProblem }: ApprovalQueueProps) {
  const router = useRouter();
  const tab = tabOf(useSearchParams().get('status'));
  const { status } = tab;
  const tabsId = useId();
  const tabId = (of: ApprovalStatus) => `${tabsId}-${of}`;
  const queue = useApprovals(status);
  const policies = useQuery(policiesQuery());
  const { notice, sending, settled, decide } = useApprovalDecision();
  const [asked, setAsked] = useState<AskedDecision | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);

  // A request that leaves the list, or "Try again" when a poll succeeds, takes the focus inside it
  // along; the panel takes it over.
  useEffect(() => {
    if (focused.current?.isConnected !== false) return;
    focused.current = null;
    if (document.activeElement === document.body) panel.current?.focus();
  });

  if (queue.failure instanceof ApiError && queue.failure.status === 403) {
    return (
      <div className="flex flex-col gap-5">
        <TabsSpace />
        <Message
          tone="progress"
          icon={LockKeyhole}
          title="Approvals are not available for your role."
          detail="Tier 2 agents and managers decide them."
          live={{ role: 'alert' }}
        />
        <TypedReason notice={notice} />
      </div>
    );
  }
  if (isRefused(queue.failure)) {
    return (
      <div className="flex flex-col gap-5">
        <TabsSpace />
        <RequestProblem error={queue.failure} />
      </div>
    );
  }

  // Decided elsewhere or expired while the reason is being typed.
  const left =
    asked !== null &&
    status === 'pending' &&
    queue.data?.nextCursor === null &&
    !queue.data.items.some(({ action }) => action.approval?.id === asked.approvalId);

  const confirm = (request: ApprovalDecisionRequest) => {
    if (asked === null) return;
    setAsked(null);
    void decide(asked.item, asked.approvalId, request);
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
        <Notice label="Decision result" notice={notice && noticeOf(notice, sending)} />
        <TypedReason notice={notice} />
        <div
          ref={panel}
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={tabId(status)}
          tabIndex={0}
          className={FOCUS_RING_ANY}
          onFocus={(event) => {
            focused.current = event.target;
          }}
          onBlur={() => {
            focused.current = null;
          }}
        >
          <RequestList
            tab={tab}
            answer={queue.data}
            queueProblem={
              queue.failure
                ? { error: queue.failure, onRetry: queue.tryAgain, retrying: queue.tryingAgain }
                : null
            }
            person={person}
            personProblem={personProblem}
            policies={policies.data?.items}
            policiesPending={policies.isPending}
            // Each poll moves it on, so an expired request loses its controls.
            now={queue.readAt}
            settled={settled}
            sending={sending}
            onAsk={setAsked}
            panel={panel}
          />
        </div>
      </div>
      <DecisionDialogs
        asked={asked}
        left={left}
        onConfirm={confirm}
        onDismiss={() => {
          setAsked(null);
        }}
        focusAfterDismiss={(opener) => {
          (opener?.isConnected ? opener : panel.current)?.focus();
        }}
      />
    </>
  );
}
