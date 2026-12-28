import type {
  ActionRecord,
  ApprovalItem,
  Case,
  DenialReason,
  SessionActionsResponse,
} from '@caselens/contracts';

import {
  ApiError,
  deniedReasonOf,
  isRequestNotVerified,
  tooManyRequestsWait,
  unavailableOf,
} from '@/shared/api-client';
import { DENIAL_WORDS } from '@/shared/constants/action-words';
import { RESULT_NOT_KNOWN, SERVER_ERROR_NOT_KNOWN } from '@/shared/constants/result-not-known';
import type { Tone } from '@/shared/models/tone';

export type DecisionOutcome =
  | { readonly kind: 'sending' }
  | { readonly kind: 'executed' }
  | { readonly kind: 'executing' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'denied'; readonly reason: DenialReason | null }
  | { readonly kind: 'self_approval' }
  | { readonly kind: 'approver_limit' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not_verified' }
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'invalid' }
  | {
      readonly kind: 'already_decided';
      readonly decision: 'approved' | 'rejected';
      readonly by: string | null;
    }
  | { readonly kind: 'expired' }
  | { readonly kind: 'closed' }
  | { readonly kind: 'not_decidable' }
  | { readonly kind: 'rate_limited'; readonly wait: string }
  | { readonly kind: 'result_not_known' }
  | { readonly kind: 'server_error' }
  | { readonly kind: 'unreached' };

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
      return `Not done: this request was already ${outcome.decision}${outcome.by === null ? '' : ` by ${outcome.by}`}.`;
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
    case 'unreached':
      return 'No answer from the server, so nothing is shown as done. Your decision may have arrived: check whether the request is still listed before you try again.';
  }
}

/** What to say about the reason typed for a rejection, or null when there is nothing to copy. */
export function describeTypedReason({ kind }: DecisionOutcome): string | null {
  if (kind === 'sending' || kind === 'rejected') return null;
  return kind === 'result_not_known' || kind === 'server_error' || kind === 'unreached'
    ? 'It is not known whether your reason was saved. You can copy it.'
    : 'The reason you typed was not saved. You can copy it.';
}

export function toneOfDecision(outcome: DecisionOutcome): Tone {
  if (outcome.kind === 'executed') return 'success';
  return outcome.kind === 'sending' || outcome.kind === 'executing' || outcome.kind === 'rejected'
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

/** Maps a failed decision; a `409` needs a fresh read of the request to say what happened. */
export function refusedOutcome(error: unknown): DecisionOutcome | 'conflict' {
  if (!(error instanceof ApiError)) return { kind: 'unreached' };
  const wait = tooManyRequestsWait(error);
  if (wait !== null) return { kind: 'rate_limited', wait };
  // No decision raises a 503 of its own, so none proves that nothing was written.
  if (unavailableOf(error) !== null) return { kind: 'result_not_known' };
  if (error.status >= 500) return { kind: 'server_error' };
  switch (error.status) {
    case 400:
      return { kind: 'invalid' };
    case 401:
      return { kind: 'signed_out' };
    case 403: {
      if (isRequestNotVerified(error)) return { kind: 'not_verified' };
      if (error.code !== 'action_denied') return { kind: 'forbidden' };
      const reason = deniedReasonOf(error.body);
      return reason === 'self_approval' || reason === 'approver_limit'
        ? { kind: reason }
        : { kind: 'refused' };
    }
    case 404:
      return { kind: 'gone' };
    case 409:
      return 'conflict';
    default:
      return { kind: 'unreached' };
  }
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
