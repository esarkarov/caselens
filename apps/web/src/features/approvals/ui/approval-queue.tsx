'use client';

import type { ApprovalDecisionRequest, ApprovalStatus } from '@caselens/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';

import { usePoliciesQuery } from '@/entities/policy';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Notice } from '@/shared/ui/notice';
import { TabList } from '@/shared/ui/tab-list';

import { QUEUE_TABS } from '../constants/queue-tabs';
import { useApprovalDecision } from '../hooks/use-approval-decision';
import { useApprovalsQueue } from '../hooks/use-approvals-queue';
import { usePanelFocus } from '../hooks/use-panel-focus';
import type { SignedInPerson } from '../models/decision';
import type { LoadProblem, UnconfirmedDecision } from '../models/queue';
import { createDecisionMessage } from '../utils/decision';
import { findTab, getTabAddress, hasLeftQueue, isAccessRefused } from '../utils/queue';
import { DecisionDialogs } from './decision-dialogs';
import { QueueRefusal } from './queue-refusal';
import { RequestList } from './request-list';
import { TypedReason } from './typed-reason';

const TAB_ITEMS = QUEUE_TABS.map(({ status, label }) => ({ key: status, label }));

export interface ApprovalQueueProps {
  person: SignedInPerson | undefined;
  personProblem: LoadProblem | null;
}

export function ApprovalQueue({ person, personProblem }: Readonly<ApprovalQueueProps>) {
  const router = useRouter();
  const tab = findTab(useSearchParams().get('status'));
  const tabsId = useId();
  const panelId = `${tabsId}-panel`;
  const queue = useApprovalsQueue(tab.status);
  const policies = usePoliciesQuery();
  const { notice, decisionInFlight, answeredRequestIds, decide } = useApprovalDecision();
  const [unconfirmedDecision, setUnconfirmedDecision] = useState<UnconfirmedDecision | null>(null);
  const { panelRef, handleFocus, handleBlur } = usePanelFocus();

  if (queue.problem !== null && isAccessRefused(queue.problem.error)) {
    return <QueueRefusal error={queue.problem.error} notice={notice} />;
  }

  function getTabId(status: ApprovalStatus) {
    return `${tabsId}-${status}`;
  }

  function handleSelectTab(status: ApprovalStatus) {
    router.push(getTabAddress(status), { scroll: false });
  }

  function handleConfirm(decision: ApprovalDecisionRequest) {
    if (unconfirmedDecision === null) return;
    setUnconfirmedDecision(null);
    void decide(unconfirmedDecision.approvalRequest, decision);
  }

  function handleDismiss() {
    setUnconfirmedDecision(null);
  }

  function focusAfterDismiss(opener: HTMLElement | null) {
    const target = opener?.isConnected ? opener : panelRef.current;
    target?.focus();
  }

  return (
    <>
      <div className="flex flex-col gap-5">
        <TabList
          label="Requests by status"
          tabs={TAB_ITEMS}
          selected={tab.status}
          panelId={() => panelId}
          tabId={getTabId}
          onSelect={handleSelectTab}
        />
        <Notice
          label="Decision result"
          notice={notice && createDecisionMessage(notice, decisionInFlight)}
        />
        <TypedReason notice={notice} />
        <div
          ref={panelRef}
          role="tabpanel"
          id={panelId}
          aria-labelledby={getTabId(tab.status)}
          tabIndex={0}
          className={FOCUS_RING_ANY}
          onFocus={handleFocus}
          onBlur={handleBlur}
        >
          <RequestList
            tab={tab}
            queue={queue}
            person={person}
            personProblem={personProblem}
            policies={policies.data?.items}
            arePoliciesPending={policies.isPending}
            answeredRequestIds={answeredRequestIds}
            decisionInFlight={decisionInFlight}
            onStartDecision={setUnconfirmedDecision}
            panelRef={panelRef}
          />
        </div>
      </div>
      <DecisionDialogs
        unconfirmedDecision={unconfirmedDecision}
        hasLeftQueue={hasLeftQueue(unconfirmedDecision, tab.status, queue.approvalsPage)}
        onConfirm={handleConfirm}
        onDismiss={handleDismiss}
        focusAfterDismiss={focusAfterDismiss}
      />
    </>
  );
}
