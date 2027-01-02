'use client';

import type { ListApprovalsResponse, PolicyVersionSummary } from '@caselens/contracts';
import { Inbox } from 'lucide-react';
import type { RefObject } from 'react';

import { isFinalAnswer } from '@/shared/api-client';
import { EmptyState } from '@/shared/ui/empty-state';
import { RequestProblem } from '@/shared/ui/request-problem';

import type { AskedDecision } from '../models/asked-decision';
import type { DecisionInFlight } from '../models/decision-in-flight';
import type { SignedInPerson } from '../models/signed-in-person';
import { standingOf } from '../utils/decision-rules';
import { inOrder } from '../utils/queue-order';
import type { QueueTab } from '../utils/queue-tabs';
import { settledText, waitingText } from '../utils/queue-words';
import { ApprovalCard } from './approval-card';
import { DecisionPanel } from './decision-panel';
import { RequestSkeleton } from './request-skeleton';

export interface LoadProblem {
  readonly error: unknown;
  readonly onRetry: () => void;
  /** A person asked again, and the list that is still there waits for the answer. */
  readonly retrying?: boolean;
}

export interface RequestListProps {
  readonly tab: QueueTab;
  /** The last answer of the queue, kept when a later read fails. */
  readonly answer: ListApprovalsResponse | undefined;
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
  readonly onAsk: (asked: AskedDecision) => void;
  /** Takes the focus of "Try again" when it leaves the page. */
  readonly panel: RefObject<HTMLElement | null>;
}

/** What stands in the place of the count and of the requests until they are there. */
export const RequestsLoading = ({ waiting }: Readonly<{ waiting: boolean }>) => (
  <>
    <p role="status" className="seen-after-a-moment text-body text-ink2">
      Loading requests…
    </p>
    <RequestSkeleton waiting={waiting} />
  </>
);

/** The requests of one tab with their count, or why they are not there yet. */
export function RequestList({
  tab: { status, list, empty, appears },
  answer,
  queueProblem,
  person,
  personProblem,
  policies,
  policiesPending,
  now,
  settled,
  sending,
  onAsk,
  panel,
}: RequestListProps) {
  const missing = [
    person === undefined ? personProblem : null,
    answer === undefined ? queueProblem : null,
  ].filter((problem) => problem !== null);
  const [first] = missing;
  if (first !== undefined) {
    return (
      <RequestProblem
        error={first.error}
        {...(isFinalAnswer(first.error)
          ? {}
          : {
              retry: {
                missing: 'The requests could not be loaded.',
                onRetry: () => {
                  for (const { onRetry } of missing) onRetry();
                },
                focusAfter: panel,
              },
            })}
      />
    );
  }
  // The limits come first too, or their sentence would move the rest of a card.
  if (answer === undefined || person === undefined || policiesPending) {
    return <RequestsLoading waiting={status === 'pending'} />;
  }

  const whole = answer.nextCursor === null;
  const rows = inOrder(status, answer).map((item) => ({
    item,
    standing: standingOf(item, person, settled, now),
  }));
  const open = rows.filter(({ standing }) => standing.kind !== 'closed').length;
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
              focusAfter: panel,
            }}
          />
        </div>
      )}
      {/* One live region for the count and for an empty queue, so that a change is announced. */}
      <div role="status" aria-label="Queue" className="text-body text-ink2">
        {rows.length === 0 ? (
          <EmptyState icon={Inbox} detail={appears}>
            {empty}
          </EmptyState>
        ) : (
          <p>{status === 'pending' ? waitingText(open, whole) : settledText(rows.length, whole)}</p>
        )}
      </div>
      {rows.length === 0 ? null : (
        <ul aria-label={list} className="flex flex-col divide-y divide-line">
          {rows.map(({ item, standing }) => {
            const approvalId = item.action.approval?.id;
            const ask = (decision: AskedDecision['decision']) => () => {
              if (approvalId !== undefined) onAsk({ decision, item, approvalId });
            };
            return (
              <ApprovalCard key={item.action.id} item={item} policies={policies}>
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
}
