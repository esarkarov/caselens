import type { ActionRef, Interaction, SessionActionsResponse } from '@caselens/contracts';

import { ApiError } from '@/shared/api-client';

import { describeOutcome, errorOutcome, type OfferBlock, type Outcome } from './command-outcome';
import { sameOffer } from './offer';
import { rejectionOf } from './rejected-proposal';

/** Why a rejection was not stored, for the dialog that still holds its reason. */
export interface DeclineProblem {
  readonly words: string;
  /** Nothing can be sent from this dialog any more; its text stays to be copied. */
  readonly final: boolean;
  /** The server may have stored it all the same. */
  readonly unknown: boolean;
}

const final = (words: string): DeclineProblem => ({ words, final: true, unknown: false });
const again = (words: string): DeclineProblem => ({ words, final: false, unknown: false });

const CHANGED = 'The card changed while you were writing.';

const BLOCKED: Partial<Readonly<Record<OfferBlock, string>>> = {
  already_requested: 'This action was requested while you were writing.',
  case_closed: 'The case is closed.',
};

export const cardChanged = (): DeclineProblem => final(CHANGED);

/** The rejection was stored although its answer did not arrive, or was a refusal of a repeat. */
export const isStored = (
  { elementId }: Interaction,
  offer: ActionRef,
  reason: string,
  fresh: SessionActionsResponse,
): boolean => rejectionOf(elementId, offer, fresh)?.decisionReason === reason;

function conflictProblem(
  interaction: Interaction,
  offer: ActionRef,
  fresh: SessionActionsResponse | null,
): DeclineProblem {
  if (fresh === null) return again('The server did not store the rejection. Try again.');
  if (fresh.surfaceRev !== interaction.rev) return cardChanged();
  const listed = fresh.offers.find(
    (candidate) => candidate.elementId === interaction.elementId && sameOffer(candidate, offer),
  );
  if (listed === undefined) return cardChanged();
  if (listed.blocked === null) return again('The server did not store the rejection. Try again.');
  return final(BLOCKED[listed.blocked] ?? 'This action is no longer available.');
}

/** `fresh` is the session read after the failure, or null when that failed too. */
export function declineProblem(
  error: unknown,
  interaction: Interaction,
  offer: ActionRef,
  fresh: SessionActionsResponse | null,
): DeclineProblem {
  const outcome: Outcome | 'conflict' = errorOutcome(error, 'action');
  if (outcome === 'conflict') return conflictProblem(interaction, offer, fresh);
  const { kind } = outcome;
  if (kind === 'gone') {
    return final(
      'The server did not find this proposal, or it cannot store a rejection yet. Reload the page to see the case as it is now.',
    );
  }
  if (kind === 'rate_limited') return again(describeOutcome(outcome, null));
  const unanswered = kind === 'unreached' || kind === 'result_not_known' || kind === 'server_error';
  // An answer below 500 is a refusal, so nothing was stored.
  if (kind === 'changed' || (unanswered && error instanceof ApiError && error.status < 500)) {
    return final('The server did not accept this rejection.');
  }
  if (!unanswered) return final(describeOutcome(outcome, null));
  return {
    words:
      'The answer of the server did not arrive, so it is not known whether the rejection was stored. You can send the same rejection again.',
    final: false,
    unknown: true,
  };
}
