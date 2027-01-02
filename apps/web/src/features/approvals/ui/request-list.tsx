'use client';

import type { PolicyVersionSummary } from '@caselens/contracts';
import type { RefObject } from 'react';

import type { SignedInPerson } from '../models/decision';
import type {
  DecisionInFlight,
  LoadProblem,
  QueueReading,
  QueueTab,
  UnconfirmedDecision,
} from '../models/queue';
import { createQueueRows } from '../utils/queue';
import { ApprovalCard } from './approval-card';
import { DecisionPanel } from './decision-panel';
import { QueueLoadProblem } from './queue-load-problem';
import { QueueRefreshProblem } from './queue-refresh-problem';
import { QueueStatus } from './queue-status';
import { RequestsLoading } from './requests-loading';

interface RequestListProps {
  tab: QueueTab;
  queue: QueueReading;
  person: SignedInPerson | undefined;
  personProblem: LoadProblem | null;
  policies: readonly PolicyVersionSummary[] | undefined;
  arePoliciesPending: boolean;
  answeredRequestIds: ReadonlySet<string>;
  decisionInFlight: DecisionInFlight | null;
  onStartDecision: (unconfirmedDecision: UnconfirmedDecision) => void;
  panelRef: RefObject<HTMLElement | null>;
}

export function RequestList({
  tab,
  queue,
  person,
  personProblem,
  policies,
  arePoliciesPending,
  answeredRequestIds,
  decisionInFlight,
  onStartDecision,
  panelRef,
}: Readonly<RequestListProps>) {
  const { approvalsPage, problem: queueProblem, readAt } = queue;
  const isWaitingTab = tab.status === 'pending';

  const missingPerson = person === undefined ? personProblem : null;
  const missingQueue = approvalsPage === undefined ? queueProblem : null;
  const [firstProblem, ...otherProblems] = [missingPerson, missingQueue].filter(
    (problem) => problem !== null,
  );
  if (firstProblem !== undefined) {
    return <QueueLoadProblem problems={[firstProblem, ...otherProblems]} panelRef={panelRef} />;
  }
  if (approvalsPage === undefined || person === undefined || arePoliciesPending) {
    return <RequestsLoading isWaitingTab={isWaitingTab} />;
  }

  const rows = createQueueRows(tab.status, approvalsPage, person, answeredRequestIds, readAt);
  return (
    <>
      {queueProblem === null ? null : (
        <QueueRefreshProblem problem={queueProblem} panelRef={panelRef} />
      )}
      <QueueStatus tab={tab} rows={rows} isComplete={approvalsPage.isComplete} />
      {rows.length === 0 ? null : (
        <ul aria-label={tab.listLabel} className="flex flex-col divide-y divide-line">
          {rows.map(({ approvalRequest, standing }) => (
            <ApprovalCard
              key={approvalRequest.id}
              approvalRequest={approvalRequest}
              policies={policies}
            >
              {isWaitingTab ? (
                <DecisionPanel
                  approvalRequest={approvalRequest}
                  standing={standing}
                  decisionInFlight={decisionInFlight}
                  onStartDecision={onStartDecision}
                />
              ) : null}
            </ApprovalCard>
          ))}
        </ul>
      )}
    </>
  );
}
