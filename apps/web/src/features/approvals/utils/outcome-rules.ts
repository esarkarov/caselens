import type { ActionRecord, ApprovalItem, Case, SessionActionsResponse } from '@caselens/contracts';

import type { DecisionOutcome } from '../models/decision-outcome';
import { hasExpired } from './decision-rules';

/** The decision may have arrived all the same. */
export const isOutcomeUnknown = ({ kind }: DecisionOutcome): boolean =>
  kind === 'result_not_known' ||
  kind === 'server_error' ||
  kind === 'unexpected' ||
  kind === 'unreached';

/** After these answers the request takes no other decision, even before the queue is read again. */
export const settlesRequest = (outcome: DecisionOutcome): boolean =>
  outcome.kind === 'executed' ||
  outcome.kind === 'executing' ||
  outcome.kind === 'failed' ||
  outcome.kind === 'rejected' ||
  outcome.kind === 'denied' ||
  outcome.kind === 'gone' ||
  outcome.kind === 'already_decided' ||
  outcome.kind === 'expired' ||
  outcome.kind === 'closed' ||
  outcome.kind === 'not_decidable';

export function mapRecordToOutcome(record: ActionRecord): DecisionOutcome {
  switch (record.status) {
    case 'executed':
    case 'executing':
    case 'failed':
    case 'rejected':
    case 'expired':
      return { kind: record.status };
    case 'denied':
      return { kind: 'denied', reason: record.denialReason };
    case 'pending_approval':
      return { kind: 'refused' };
  }
}

/** What happened to a request whose decision got a `409`, from what the server says now. */
export function resolveDecisionConflict(
  approvalRequest: ApprovalItem,
  sessionActions: SessionActionsResponse,
  currentCase: Case,
  now: number,
): DecisionOutcome {
  const approval = sessionActions.actions.find(
    (action) => action.id === approvalRequest.action.id,
  )?.approval;
  if (!approval) return { kind: 'not_decidable' };
  if (approval.status === 'approved' || approval.status === 'rejected') {
    return {
      kind: 'already_decided',
      decision: approval.status,
      by: approval.decidedBy?.name ?? null,
    };
  }
  if (hasExpired(approval, now)) return { kind: 'expired' };
  return currentCase.status === 'closed' ? { kind: 'closed' } : { kind: 'not_decidable' };
}
