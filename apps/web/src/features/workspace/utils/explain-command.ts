import type {
  ActionRecord,
  ActionRequest,
  Interaction,
  SessionActionsResponse,
  SessionSnapshot,
} from '@caselens/contracts';

import { DENIAL_WORDS } from '@/shared/constants/action-words';
import {
  RESULT_NOT_KNOWN,
  SERVER_ERROR_NOT_KNOWN,
  UNEXPECTED_NOT_KNOWN,
} from '@/shared/constants/result-not-known';
import type { Tone } from '@/shared/models/tone';

import type { OfferBlock, Outcome } from '../models/command-outcome';
import type { InProgress } from '../models/in-progress';
import { describeRunCap } from './explain-run-cap';
import { isActiveRun } from './run-status';

export const BLOCK_WORDS: Readonly<Record<OfferBlock, string>> = {
  ...DENIAL_WORDS,
  already_requested: 'it was already requested',
  case_closed: 'the case is closed',
  answered: 'the server already answered this proposal',
};

/** The summary alone would read as if the action itself were running. */
export function describeInProgress({ kind, summary }: InProgress): string {
  if (kind === 'action') return describeOutcome({ kind: 'executing' }, summary);
  const proposal = summary === null ? 'the proposal' : `the proposal “${summary}”`;
  return `In progress: rejecting ${proposal}. The result is not known yet.`;
}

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
    case 'unexpected':
      return UNEXPECTED_NOT_KNOWN;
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
  if (
    outcome.kind === 'result_not_known' ||
    outcome.kind === 'server_error' ||
    outcome.kind === 'unexpected' ||
    outcome.kind === 'unreached'
  ) {
    return 'warning';
  }
  return outcome.kind === 'pending_approval' ||
    outcome.kind === 'executing' ||
    outcome.kind === 'agent_started' ||
    outcome.kind === 'reject_recorded' ||
    outcome.kind === 'reject_cancelled' ||
    outcome.kind === 'proposal_rejected'
    ? 'progress'
    : 'problem';
}

/**
 * No answer, an unavailable server, an unexpected error, or a `429` that did nothing yet keeps the
 * request, and its key, for a retry.
 */
export const isTerminal = (outcome: Outcome): boolean =>
  outcome.kind !== 'unreached' &&
  outcome.kind !== 'unavailable_not_sent' &&
  outcome.kind !== 'prices_not_set' &&
  outcome.kind !== 'result_not_known' &&
  outcome.kind !== 'server_error' &&
  outcome.kind !== 'unexpected' &&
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

/** After these answers a run that the server accepted is on its way. */
export const startsRun = (outcome: Outcome): boolean =>
  outcome.kind === 'agent_started' || outcome.kind === 'reject_recorded';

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
