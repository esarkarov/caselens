'use client';

import type { ListApprovalsResponse, PolicyVersionSummary } from '@caselens/contracts';
import { Inbox } from 'lucide-react';
import type { RefObject } from 'react';

import { EmptyState } from '@/shared/ui/empty-state';
import { RequestProblem } from '@/shared/ui/request-problem';

import type { DecisionInFlight } from '../models/decision-in-flight';
import type { LoadProblem } from '../models/load-problem';
import type { SignedInPerson } from '../models/signed-in-person';
import type { UnconfirmedDecision } from '../models/unconfirmed-decision';
import { countUndecided, deriveQueueRows } from '../utils/queue-rows';
import type { QueueTab } from '../utils/queue-tabs';
import { pastRequestsText, waitingText } from '../utils/queue-words';
import { ApprovalCard } from './approval-card';
import { DecisionPanel } from './decision-panel';
import { QueueLoadProblem } from './queue-load-problem';
import { RequestsLoading } from './requests-loading';

export interface RequestListProps {
  readonly tab: QueueTab;
  /** The last answer of the queue, kept when a later read fails. */
  readonly approvalsPage: ListApprovalsResponse | undefined;
  readonly queueProblem: LoadProblem | null;
  /** Who is signed in, or undefined until the server says. */
  readonly person: SignedInPerson | undefined;
  readonly personProblem: LoadProblem | null;
  /** Undefined also when the limits could not be read; a card then leaves them out. */
  readonly policies: readonly PolicyVersionSummary[] | undefined;
  readonly policiesPending: boolean;
  /** The time that decides whether a request has expired. */
  readonly now: number;
  /** Approvals that the server already answered for. */
  readonly settled: ReadonlySet<string>;
  readonly sending: DecisionInFlight | null;
  readonly onStartDecision: (unconfirmedDecision: UnconfirmedDecision) => void;
  /** Takes the focus of "Try again" when it leaves the page. */
  readonly panelRef: RefObject<HTMLElement | null>;
}

/** The requests of one tab with their count, or why they are not there yet. */
export function RequestList({
  tab: { status, listLabel, emptyTitle, emptyDetail },
  approvalsPage,
  queueProblem,
  person,
  personProblem,
  policies,
  policiesPending,
  now,
  settled,
  sending,
  onStartDecision,
  panelRef,
}: RequestListProps) {
  const [firstProblem, ...otherProblems] = [
    person === undefined ? personProblem : null,
    approvalsPage === undefined ? queueProblem : null,
  ].filter((problem) => problem !== null);
  if (firstProblem !== undefined) {
    return <QueueLoadProblem problems={[firstProblem, ...otherProblems]} panelRef={panelRef} />;
  }
  // The limits come first too, or their sentence would move the rest of a card.
  if (approvalsPage === undefined || person === undefined || policiesPending) {
    return <RequestsLoading waiting={status === 'pending'} />;
  }

  const isComplete = approvalsPage.nextCursor === null;
  const rows = deriveQueueRows(status, approvalsPage, person, settled, now);
  return (
    <>
      {queueProblem === null ? null : (
        <div className="pb-5">
          <RequestProblem
            error={queueProblem.error}
            retry={{
              missing: 'The queue could not be refreshed, so this list may be out of date.',
              onRetry: queueProblem.onRetry,
              kept: true,
              retrying: queueProblem.retrying ?? false,
              focusAfter: panelRef,
            }}
          />
        </div>
      )}
      {/* One live region for the count and for an empty queue, so that a change is announced. */}
      <div role="status" aria-label="Queue" className="text-body text-ink2">
        {rows.length === 0 ? (
          <EmptyState icon={Inbox} detail={emptyDetail}>
            {emptyTitle}
          </EmptyState>
        ) : (
          <p>
            {status === 'pending'
              ? waitingText(countUndecided(rows), isComplete)
              : pastRequestsText(rows.length, isComplete)}
          </p>
        )}
      </div>
      {rows.length === 0 ? null : (
        <ul aria-label={listLabel} className="flex flex-col divide-y divide-line">
          {rows.map(({ approvalRequest, standing }) => {
            const approvalId = approvalRequest.action.approval?.id;
            const startDecision = (decision: UnconfirmedDecision['decision']) => () => {
              if (approvalId !== undefined) {
                onStartDecision({ decision, approvalRequest, approvalId });
              }
            };
            return (
              <ApprovalCard
                key={approvalRequest.action.id}
                approvalRequest={approvalRequest}
                policies={policies}
              >
                {status === 'pending' ? (
                  <DecisionPanel
                    approvalRequest={approvalRequest}
                    standing={standing}
                    sending={
                      sending !== null && sending.approvalId === approvalId
                        ? sending.decision
                        : null
                    }
                    busy={sending !== null}
                    onApprove={startDecision('approve')}
                    onReject={startDecision('reject')}
                  />
                ) : null}
              </ApprovalCard>
            );
          })}
        </ul>
      )}
    </>
  );
}
