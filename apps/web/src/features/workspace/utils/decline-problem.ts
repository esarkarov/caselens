import type { ActionRef, Interaction, SessionActionsResponse } from '@caselens/contracts';

import { rejectionOf } from '@/entities/session/rules';
import { UNEXPECTED_NOT_KNOWN } from '@/shared/constants/result-not-known';

import type { OfferBlock } from '../models/command-outcome';
import { listedOffer } from './listed-offer';

/** Why a rejection was not stored, for the dialog that still holds its reason. */
export interface DeclineProblem {
  readonly words: string;
  /** Nothing can be sent from this dialog any more; its text stays to be copied. */
  readonly final: boolean;
  /** The server may have stored it all the same. */
  readonly unknown: boolean;
}

export const final = (words: string): DeclineProblem => ({ words, final: true, unknown: false });
export const again = (words: string): DeclineProblem => ({ words, final: false, unknown: false });

const CHANGED = 'The card changed while you were writing.';

const BLOCKED: Partial<Readonly<Record<OfferBlock, string>>> = {
  already_requested: 'This action was requested while you were writing.',
  case_closed: 'The case is closed.',
};

export const cardChanged = (): DeclineProblem => final(CHANGED);

/** After an unexpected error; the same rejection can be sent again. */
export const UNEXPECTED_PROBLEM: DeclineProblem = {
  words: UNEXPECTED_NOT_KNOWN,
  final: false,
  unknown: true,
};

/** The rejection was stored although its answer did not arrive, or was a refusal of a repeat. */
export const isStored = (
  { elementId }: Interaction,
  offer: ActionRef,
  reason: string,
  fresh: SessionActionsResponse,
): boolean => rejectionOf(elementId, offer, fresh)?.decisionReason === reason;

export function conflictProblem(
  interaction: Interaction,
  offer: ActionRef,
  fresh: SessionActionsResponse | null,
): DeclineProblem {
  if (fresh === null) return again('The server did not store the rejection. Try again.');
  if (fresh.surfaceRev !== interaction.rev) return cardChanged();
  const listed = listedOffer(fresh, interaction.elementId, offer);
  if (listed === null) return cardChanged();
  if (listed.blocked === null) return again('The server did not store the rejection. Try again.');
  return final(BLOCKED[listed.blocked] ?? 'This action is no longer available.');
}
