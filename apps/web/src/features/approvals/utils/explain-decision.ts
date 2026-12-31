import type { ActionRecord, ApprovalItem, Case, SessionActionsResponse } from '@caselens/contracts';

import { DENIAL_WORDS } from '@/shared/constants/action-words';
import {
  RESULT_NOT_KNOWN,
  SERVER_ERROR_NOT_KNOWN,
  UNEXPECTED_NOT_KNOWN,
} from '@/shared/constants/result-not-known';
import type { NoticeTone } from '@/shared/models/tone';

import type { DecisionOutcome } from '../models/decision-outcome';

export function describeDecision(outcome: DecisionOutcome): string {
  switch (outcome.kind) {
    case 'sending':
      return 'Sending your decision…';
    case 'executed':
      return 'Approved. The server ran the action.';
    case 'executing':
      return 'In progress. The result is not known yet.';
    case 'failed':
      return 'Approved, but the action failed and changed nothing.';
    case 'rejected':
      return 'Rejected. Nothing ran.';
    case 'denied':
      return outcome.reason === null
        ? 'Not done: the server denied this action.'
        : `Not done: the server denied this action because ${DENIAL_WORDS[outcome.reason]}.`;
    case 'self_approval':
      return 'Not done: you made this request, so someone else has to decide it.';
    case 'approver_limit':
      return 'Not done: with this request, the refunds on the order are above your approval limit.';
    case 'refused':
      return 'Not done: the server refused your decision.';
    case 'forbidden':
      return 'Not done: your role cannot decide requests.';
    case 'not_verified':
      return 'Not done: this page is out of date. Reload the page, then decide again.';
    case 'signed_out':
      return 'Not done: you are signed out.';
    case 'gone':
      return 'Not done: this request no longer exists, or you can no longer see its case.';
    case 'invalid':
      return 'Not done: the server did not accept this decision.';
    case 'already_decided':
      return `Already decided: ${outcome.by === null ? `this request was ${outcome.decision}` : `${outcome.by} ${outcome.decision} this request`}. Your decision changed nothing.`;
    case 'expired':
      return 'Not done: this request expired before your decision.';
    case 'closed':
      return 'Not done: the case is closed.';
    case 'not_decidable':
      return 'Not done: this request can no longer be decided.';
    case 'rate_limited':
      return `Not done: too many decisions in a short time, so the server did nothing. Try again ${outcome.wait}.`;
    case 'result_not_known':
      return RESULT_NOT_KNOWN;
    case 'server_error':
      return SERVER_ERROR_NOT_KNOWN;
    case 'unexpected':
      return UNEXPECTED_NOT_KNOWN;
    case 'unreached':
      return 'No answer from the server, so nothing is shown as done. Your decision may have arrived: check whether the request is still listed before you try again.';
  }
}

/** The decision may have arrived all the same. */
const isUnknown = ({ kind }: DecisionOutcome): boolean =>
  kind === 'result_not_known' ||
  kind === 'server_error' ||
  kind === 'unexpected' ||
  kind === 'unreached';

/** What to say about the reason typed for a rejection, or null when there is nothing to copy. */
export function describeTypedReason(outcome: DecisionOutcome): string | null {
  if (outcome.kind === 'sending' || outcome.kind === 'rejected') return null;
  return isUnknown(outcome)
    ? 'It is not known whether your reason was saved. You can copy it.'
    : 'The reason you typed was not saved. You can copy it.';
}

/** That somebody else was faster is information: nothing went wrong. */
export function toneOfDecision(outcome: DecisionOutcome): NoticeTone {
  if (outcome.kind === 'sending') return 'sending';
  if (outcome.kind === 'executed') return 'success';
  if (isUnknown(outcome)) return 'warning';
  return outcome.kind === 'executing' ||
    outcome.kind === 'rejected' ||
    outcome.kind === 'already_decided'
    ? 'progress'
    : 'problem';
}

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

export function recordedOutcome(record: ActionRecord): DecisionOutcome {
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

/** What became of a request that is no longer waiting, for the page and not for one decision. */
export function describeResult(record: ActionRecord): string {
  if (record.status === 'expired') return 'Expired. Nobody decided it in time, and nothing ran.';
  return describeDecision(
    record.status === 'pending_approval' ? { kind: 'executing' } : recordedOutcome(record),
  );
}

export function conflictOutcome(
  item: ApprovalItem,
  fresh: SessionActionsResponse,
  found: Case,
  now: number,
): DecisionOutcome {
  const approval = fresh.actions.find((action) => action.id === item.action.id)?.approval;
  if (!approval) return { kind: 'not_decidable' };
  if (approval.status === 'approved' || approval.status === 'rejected') {
    return {
      kind: 'already_decided',
      decision: approval.status,
      by: approval.decidedBy?.name ?? null,
    };
  }
  if (approval.status === 'expired' || Date.parse(approval.expiresAt) <= now) {
    return { kind: 'expired' };
  }
  return found.status === 'closed' ? { kind: 'closed' } : { kind: 'not_decidable' };
}
