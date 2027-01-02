'use client';

import type { ApprovalDecisionRequest, ApprovalStatus } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';

import { policiesQuery } from '@/entities/policy';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Notice } from '@/shared/ui/notice';
import { TabList } from '@/shared/ui/tab-list';

import { isAccessRefused } from '../api/approvals';
import { useApprovalDecision } from '../hooks/use-approval-decision';
import { useApprovals } from '../hooks/use-approvals';
import { usePanelFocus } from '../hooks/use-panel-focus';
import type { LoadProblem } from '../models/load-problem';
import type { SignedInPerson } from '../models/signed-in-person';
import type { UnconfirmedDecision } from '../models/unconfirmed-decision';
import { createDecisionFeedback } from '../utils/decision-feedback';
import { hasLeftQueue } from '../utils/queue-rows';
import { QUEUE_TABS, tabAddress, tabForStatus } from '../utils/queue-tabs';
import { DecisionDialogs } from './decision-dialogs';
import { QueueRefusal } from './queue-refusal';
import { RequestList } from './request-list';
import { TypedReason } from './typed-reason';

const TABS = QUEUE_TABS.map(({ status, label }) => ({ key: status, label }));

export interface ApprovalQueueProps {
  /** Who is signed in, or undefined until the server says. */
  readonly person: SignedInPerson | undefined;
  /** Set when the server could not say who is signed in. */
  readonly personProblem: LoadProblem | null;
}

export function ApprovalQueue({ person, personProblem }: ApprovalQueueProps) {
  const router = useRouter();
  const tab = tabForStatus(useSearchParams().get('status'));
  const { status } = tab;
  const tabsId = useId();
  const tabId = (of: ApprovalStatus) => `${tabsId}-${of}`;
  const queue = useApprovals(status);
  const policies = useQuery(policiesQuery());
  const { notice, sending, settled, decide } = useApprovalDecision();
  const [unconfirmedDecision, setUnconfirmedDecision] = useState<UnconfirmedDecision | null>(null);
  const { panelRef, onFocus, onBlur } = usePanelFocus();

  if (isAccessRefused(queue.failure)) {
    return <QueueRefusal error={queue.failure} notice={notice} />;
  }

  const confirm = (decisionRequest: ApprovalDecisionRequest) => {
    if (unconfirmedDecision === null) return;
    setUnconfirmedDecision(null);
    void decide(
      unconfirmedDecision.approvalRequest,
      unconfirmedDecision.approvalId,
      decisionRequest,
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
        <Notice
          label="Decision result"
          notice={notice && createDecisionFeedback(notice, sending)}
        />
        <TypedReason notice={notice} />
        <div
          ref={panelRef}
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={tabId(status)}
          tabIndex={0}
          className={FOCUS_RING_ANY}
          onFocus={onFocus}
          onBlur={onBlur}
        >
          <RequestList
            tab={tab}
            approvalsPage={queue.data}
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
            onStartDecision={setUnconfirmedDecision}
            panelRef={panelRef}
          />
        </div>
      </div>
      <DecisionDialogs
        unconfirmedDecision={unconfirmedDecision}
        hasLeftQueue={hasLeftQueue(unconfirmedDecision, status, queue.data)}
        onConfirm={confirm}
        onDismiss={() => {
          setUnconfirmedDecision(null);
        }}
        focusAfterDismiss={(opener) => {
          (opener?.isConnected ? opener : panelRef.current)?.focus();
        }}
      />
    </>
  );
}
