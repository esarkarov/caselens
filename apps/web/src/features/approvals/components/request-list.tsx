'use client';

import type { ListApprovalsResponse, PolicyVersionSummary } from '@caselens/contracts';

import { isFinalAnswer } from '@/shared/api-client';
import { RequestProblem } from '@/shared/ui/request-problem';

import type { SentDecision } from '../hooks/use-approval-decision';
import type { AskedDecision } from '../models/asked-decision';
import { standingOf, type Person } from '../utils/decision-standing';
import { inOrder } from '../utils/queue-order';
import type { QueueTab } from '../utils/queue-tabs';
import { settledText, waitingText } from '../utils/queue-words';
import { ApprovalCard } from './approval-card';
import { DecisionPanel } from './decision-panel';

export interface LoadProblem {
  readonly error: unknown;
  readonly onRetry: () => void;
}

export interface RequestListProps {
  readonly tab: QueueTab;
  /** The last answer of the queue, kept when a later read fails. */
  readonly answer: ListApprovalsResponse | undefined;
  readonly queueProblem: LoadProblem | null;
  /** Who is signed in, or undefined until the server says. */
  readonly person: Person | undefined;
  readonly personProblem: LoadProblem | null;
  /** Undefined also when the limits could not be read; a card then leaves them out. */
  readonly policies: readonly PolicyVersionSummary[] | undefined;
  readonly policiesPending: boolean;
  /** The time that decides whether a request has expired. */
  readonly now: number;
  /** Approvals that the server already answered for. */
  readonly settled: ReadonlySet<string>;
  readonly sending: SentDecision | null;
  readonly onAsk: (asked: AskedDecision) => void;
  /** Moves the focus to the panel, because "Try again" leaves the page when it is pressed. */
  readonly onTakeFocus: () => void;
}

/** The shape of one request, so that the page keeps its place when the answer comes. */
const LoadingCard = () => (
  <div className="flex flex-col gap-3 py-8.5">
    <p role="status" className="text-body text-ink2">
      Loading requests…
    </p>
    <div aria-hidden="true" className="flex flex-col gap-4">
      <div className="h-14 w-56 max-w-full bg-line" />
      <div className="h-5 w-96 max-w-full bg-line" />
      <div className="h-20 w-full max-w-2xl bg-line" />
      <div className="h-11 w-full max-w-2xl bg-line" />
    </div>
  </div>
);

/** The requests of one tab with their count, or why they are not there yet. */
export function RequestList({
  tab: { status, list, empty },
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
  onTakeFocus,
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
                  onTakeFocus();
                  for (const { onRetry } of missing) onRetry();
                },
              },
            })}
      />
    );
  }
  // The limits come first too, or their sentence would move the rest of a card.
  if (answer === undefined || person === undefined || policiesPending) return <LoadingCard />;

  const whole = answer.nextCursor === null;
  const rows = inOrder(status, answer).map((item) => ({
    item,
    standing: standingOf(item, person, settled, now),
  }));
  const open = rows.filter(({ standing }) => standing.kind !== 'closed').length;
  return (
    <>
      {queueProblem === null ? null : (
        <RequestProblem
          error={queueProblem.error}
          retry={{
            missing: 'The queue could not be refreshed, so this list may be out of date.',
            onRetry: () => {
              onTakeFocus();
              queueProblem.onRetry();
            },
          }}
        />
      )}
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
