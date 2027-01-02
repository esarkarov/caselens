import type { ApprovalItem, ApprovalStatus, ListApprovalsResponse } from '@caselens/contracts';

import type { DecisionInFlight } from '../models/decision-in-flight';
import type { DecisionStanding } from '../models/decision-standing';
import type { SignedInPerson } from '../models/signed-in-person';
import type { UnconfirmedDecision } from '../models/unconfirmed-decision';
import { standingOf } from './decision-rules';
import { isWholeList, orderRequests } from './queue-order';

interface QueueRow {
  readonly approvalRequest: ApprovalItem;
  readonly standing: DecisionStanding;
}

/** The requests of one tab in their order, each with what this person can do with it. */
export const deriveQueueRows = (
  status: ApprovalStatus,
  approvalsPage: ListApprovalsResponse,
  person: SignedInPerson,
  settled: ReadonlySet<string>,
  now: number,
): readonly QueueRow[] =>
  orderRequests(status, approvalsPage).map((approvalRequest) => ({
    approvalRequest,
    standing: standingOf(approvalRequest, person, settled, now),
  }));

/** The decision on its way for this request, or null when it is for another one or there is none. */
export const decisionInFlightFor = (
  { action }: ApprovalItem,
  sending: DecisionInFlight | null,
): DecisionInFlight['decision'] | null =>
  sending !== null && sending.approvalId === action.approval?.id ? sending.decision : null;

/** The person's own requests count too: they wait for somebody else. */
export const countUndecided = (rows: readonly QueueRow[]): number =>
  rows.filter(({ standing }) => standing.kind !== 'closed').length;

/**
 * Whether the request was decided elsewhere or expired while its decision is being confirmed. Only
 * the whole Waiting list can say so: another tab or a first page may leave out a waiting request.
 */
export const hasLeftQueue = (
  unconfirmedDecision: UnconfirmedDecision | null,
  status: ApprovalStatus,
  approvalsPage: ListApprovalsResponse | undefined,
): boolean =>
  unconfirmedDecision !== null &&
  status === 'pending' &&
  approvalsPage !== undefined &&
  isWholeList(approvalsPage) &&
  !approvalsPage.items.some(({ action }) => action.approval?.id === unconfirmedDecision.approvalId);
