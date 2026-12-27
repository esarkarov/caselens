import {
  ActionRef,
  DenialReason,
  type ActionOffer,
  type ActionRecord,
  type ActionRequest,
  type Interaction,
  type SessionActionsResponse,
  type SessionSnapshot,
  type Surface,
} from '@caselens/contracts';

import {
  ApiError,
  deniedReasonOf,
  isRequestNotVerified,
  tooManyRequestsWait,
  unavailableOf,
} from '@/shared/api-client';
import { DENIAL_WORDS } from '@/shared/lib/action-words';
import { RESULT_NOT_KNOWN, SERVER_ERROR_NOT_KNOWN } from '@/shared/lib/result-not-known';
import type { Tone } from '@/shared/ui/notice';

import { canonicalJson } from './canonical-json';
import { describeRunCap, runCapReached, type RunCapReached } from './run-cap';
import { isActiveRun } from './session-stream';

export type OfferBlock = NonNullable<ActionOffer['blocked']> | 'answered';

export type Outcome =
  | { readonly kind: 'executed' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'pending_approval' }
  | { readonly kind: 'executing' }
  | { readonly kind: 'not_executed'; readonly status: 'rejected' | 'expired' }
  | { readonly kind: 'denied'; readonly reason: DenialReason | null }
  | { readonly kind: 'blocked'; readonly reason: OfferBlock }
  | { readonly kind: 'stale' }
  | { readonly kind: 'taken' }
  | { readonly kind: 'closed' }
  | { readonly kind: 'key_reused' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not_verified' }
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'unreached' }
  | { readonly kind: 'unavailable_not_sent' }
  | { readonly kind: 'prices_not_set' }
  | { readonly kind: 'result_not_known' }
  | { readonly kind: 'server_error' }
  | { readonly kind: 'rate_limited'; readonly wait: string }
  | { readonly kind: 'run_cap'; readonly reached: RunCapReached }
  | { readonly kind: 'busy' }
  | { readonly kind: 'agent_started' }
  | { readonly kind: 'agent_busy' }
  | { readonly kind: 'agent_refused' }
  | { readonly kind: 'agent_invalid' }
  | { readonly kind: 'reject_recorded' }
  | { readonly kind: 'reject_busy' }
  | { readonly kind: 'reject_forbidden' }
  /** The card's action was requested before: `why` is what the card itself says of it. */
  | { readonly kind: 'reject_settled'; readonly why: string; readonly waiting: boolean }
  | { readonly kind: 'reject_cancelled' }
  | { readonly kind: 'proposal_rejected' }
  | { readonly kind: 'reject_not_stored' };

export const BLOCK_WORDS: Readonly<Record<OfferBlock, string>> = {
  ...DENIAL_WORDS,
  already_requested: 'it was already requested',
  case_closed: 'the case is closed',
  answered: 'the server already answered this proposal',
};

/**
 * What the server answered. `summary` is its own text for the action, which names it in a result,
 * or null when it gave none.
 */
export function describeOutcome(outcome: Outcome, summary: string | null): string {
  const named = summary === null ? '' : `: ${summary}`;
  switch (outcome.kind) {
    case 'executed':
      return summary === null ? 'Done. The server ran the action.' : `Done${named}.`;
    case 'failed':
      return `Failed${named}. Nothing changed. You can try it again.`;
    case 'pending_approval':
      return `Waiting for approval${named}. Nothing has run yet.`;
    case 'executing':
      return `In progress${named}. The result is not known yet.`;
    case 'not_executed':
      return `Not done${named}. This request was ${outcome.status}.`;
    case 'denied':
      return outcome.reason === null
        ? `Not done${named}. The server denied it.`
        : `Not done${named}. The server denied it because ${DENIAL_WORDS[outcome.reason]}.`;
    case 'blocked':
      return `Not sent: ${BLOCK_WORDS[outcome.reason]}.`;
    case 'stale':
      return 'Not done: the card changed since you saw it. Review the updated view.';
    case 'taken':
      return 'Not done: this action was already requested.';
    case 'closed':
      return 'Not done: the case is closed.';
    case 'key_reused':
      return 'Not done: the server refused a repeated request. Try again.';
    case 'gone':
      return 'Not done: this proposal no longer exists.';
    case 'changed':
      return 'Not done: the proposed values changed. Review the updated view.';
    case 'forbidden':
      return 'Not done: your role cannot do this.';
    case 'not_verified':
      return 'Not done: this page is out of date. Reload the page, then try again.';
    case 'signed_out':
      return 'Not done: you are signed out.';
    case 'unreached':
      return 'No answer from the server, so nothing is shown as done. Retry sends the same request again.';
    case 'unavailable_not_sent':
      return 'Not sent: the server is unavailable right now. Nothing was sent. If this continues, ask an administrator.';
    case 'prices_not_set':
      return 'Not sent: runs are paused until an operator sets the model prices. Nothing was sent to the model.';
    case 'result_not_known':
      return RESULT_NOT_KNOWN;
    case 'server_error':
      return SERVER_ERROR_NOT_KNOWN;
    case 'rate_limited':
      return `Not done: too many requests in a short time, so the server did nothing. Retry ${outcome.wait}.`;
    case 'run_cap':
      return describeRunCap(outcome.reached);
    case 'busy':
      return 'Not sent: wait for the answer to the previous request.';
    case 'agent_started':
      return 'Sent to the agent. It is working on it.';
    case 'agent_busy':
      return 'Not sent: the agent is still working. Try again when the run ends.';
    case 'agent_refused':
      return 'Not sent: nothing is pending for this card, or the case is closed.';
    case 'agent_invalid':
      return 'Not sent: the agent route did not accept these values.';
    case 'reject_recorded':
      return `Rejected${named}. Nothing ran, and the agent was told your reason.`;
    case 'reject_busy':
      return 'Not saved: the agent is still working, so the rejection was not recorded. Try again when the run ends.';
    case 'reject_forbidden':
      return 'Not done: only the person who requested it can reject this request here.';
    case 'reject_settled':
      return outcome.waiting
        ? `Not sent. ${outcome.why} To reject it, use “Reject this request” under Requests.`
        : `Not sent. ${outcome.why}`;
    case 'reject_cancelled':
      return 'Rejection cancelled. Nothing was sent.';
    case 'proposal_rejected':
      return `Proposal rejected${named}. Your reason is stored. Nothing ran, and no run was started.`;
    case 'reject_not_stored':
      return 'Not rejected: the server did not store the rejection.';
  }
}

export function toneOf(outcome: Outcome): Tone {
  if (outcome.kind === 'executed') return 'success';
  return outcome.kind === 'pending_approval' ||
    outcome.kind === 'executing' ||
    outcome.kind === 'agent_started' ||
    outcome.kind === 'reject_recorded' ||
    outcome.kind === 'proposal_rejected'
    ? 'progress'
    : 'problem';
}

/**
 * No answer, an unavailable server, or a `429` that did nothing yet keeps the request, and its
 * key, for a retry.
 */
export const isTerminal = (outcome: Outcome): boolean =>
  outcome.kind !== 'unreached' &&
  outcome.kind !== 'unavailable_not_sent' &&
  outcome.kind !== 'prices_not_set' &&
  outcome.kind !== 'result_not_known' &&
  outcome.kind !== 'server_error' &&
  outcome.kind !== 'rate_limited';

/** After these answers the proposal on screen may not be sent again. */
export const settlesOffer = (outcome: Outcome): boolean =>
  outcome.kind === 'denied' ||
  outcome.kind === 'not_executed' ||
  outcome.kind === 'taken' ||
  outcome.kind === 'closed' ||
  outcome.kind === 'gone' ||
  outcome.kind === 'changed' ||
  outcome.kind === 'forbidden';

export function recordOutcome(record: ActionRecord): Outcome {
  switch (record.status) {
    case 'executed':
    case 'failed':
    case 'pending_approval':
    case 'executing':
      return { kind: record.status };
    case 'denied':
      return { kind: 'denied', reason: record.denialReason };
    case 'rejected':
    case 'expired':
      return { kind: 'not_executed', status: record.status };
  }
}

function denialReasonOf(error: ApiError): DenialReason | null {
  const reason = DenialReason.safeParse(deniedReasonOf(error.body));
  return reason.success ? reason.data : null;
}

/** Maps a failed command; a `409` needs a fresh read of the session to say what changed. */
export function errorOutcome(error: unknown, route: 'action' | 'agent'): Outcome | 'conflict' {
  if (!(error instanceof ApiError)) return { kind: 'unreached' };
  const reached = runCapReached(error);
  if (reached !== null) return { kind: 'run_cap', reached };
  const wait = tooManyRequestsWait(error);
  if (wait !== null) return { kind: 'rate_limited', wait };
  const unavailable = unavailableOf(error);
  // Only the agent route's own 503 comes before anything is stored; an action's 503 proves nothing.
  if (unavailable !== null) {
    if (unavailable !== 'reported' || route !== 'agent') return { kind: 'result_not_known' };
    return error.reason === 'prices_not_set'
      ? { kind: 'prices_not_set' }
      : { kind: 'unavailable_not_sent' };
  }
  if (error.status >= 500) return { kind: 'server_error' };
  switch (error.status) {
    case 401:
      return { kind: 'signed_out' };
    case 403:
      if (isRequestNotVerified(error)) return { kind: 'not_verified' };
      return error.code === 'action_denied'
        ? { kind: 'denied', reason: denialReasonOf(error) }
        : { kind: 'forbidden' };
    case 404:
      return { kind: 'gone' };
    case 400:
      return route === 'action' ? { kind: 'changed' } : { kind: 'agent_invalid' };
    case 409:
      return 'conflict';
    default:
      return { kind: 'unreached' };
  }
}

export function actionConflict(body: ActionRequest, fresh: SessionActionsResponse): Outcome {
  if (fresh.surfaceRev !== body.surfaceRev) return { kind: 'stale' };
  const offer = fresh.offers.find((candidate) => candidate.elementId === body.elementId);
  if (offer?.blocked === 'case_closed') return { kind: 'closed' };
  if (offer?.blocked === 'already_requested') return { kind: 'taken' };
  return { kind: 'key_reused' };
}

export function interactionConflict(interaction: Interaction, fresh: SessionSnapshot): Outcome {
  const { surface } = fresh;
  if (surface?.surfaceId !== interaction.surfaceId || surface.rev !== interaction.rev) {
    return { kind: 'stale' };
  }
  return isActiveRun(fresh.run?.status) ? { kind: 'agent_busy' } : { kind: 'agent_refused' };
}

/** The requester's reject has its own words for the answers that differ from other agent events. */
const REJECT_WORDING: Partial<Readonly<Record<Outcome['kind'], Outcome>>> = {
  agent_started: { kind: 'reject_recorded' },
  agent_busy: { kind: 'reject_busy' },
  forbidden: { kind: 'reject_forbidden' },
};

export const rejectOutcome = (outcome: Outcome): Outcome => REJECT_WORDING[outcome.kind] ?? outcome;

/** The action a card on the stored surface offers, read from its props. */
export function offerAt(surface: Surface | null, elementId: string): ActionRef | null {
  if (surface === null || !Object.hasOwn(surface.elements, elementId)) return null;
  const props = surface.elements[elementId]?.props;
  const action = ActionRef.safeParse(props === undefined ? undefined : props['action']);
  return action.success ? action.data : null;
}

export const sameOffer = (a: ActionRef, b: ActionRef): boolean =>
  a.actionId === b.actionId && canonicalJson(a.args) === canonicalJson(b.args);

export const offerKeyOf = (surface: Surface, offer: ActionRef): string =>
  `${surface.surfaceId}\u0000${String(surface.rev)}\u0000${offer.actionId}\u0000${canonicalJson(offer.args)}`;
