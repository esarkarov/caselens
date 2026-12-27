import type {
  ActionRef,
  ActionStatus,
  Interaction,
  SessionActionsResponse,
} from '@caselens/contracts';

import { sameOffer } from './command-outcome';
import { refusalOf } from './offer-refusal';
import { rejectionOf } from './rejected-proposal';

/** A reject waiting for its reason, from the card's event or from the actions panel. */
export interface PendingRejection {
  readonly interaction: Interaction;
  readonly source: 'card' | 'panel';
  /** The stored request that the panel rejects; a card names none. */
  readonly requestId: string | null;
  /** The action the person chose to reject; a card that offers another one by now is not it. */
  readonly offer: ActionRef;
  readonly summary: string | null;
}

const ENDED_WORDS: Readonly<Record<Exclude<ActionStatus, 'pending_approval'>, string>> = {
  executing: 'This request was approved and is being carried out.',
  executed: 'This request was approved, and the server ran it.',
  failed: 'This request was approved, but the action failed and changed nothing.',
  denied: 'The server denied this request.',
  rejected: 'This request was already rejected.',
  expired: 'This request expired.',
};

/** Why the reject that a person is still writing can no longer be sent, or null while it can. */
export function rejectionEnd(
  { source, requestId, interaction, offer }: PendingRejection,
  known: SessionActionsResponse,
): string | null {
  const { offers, actions } = known;
  if (source === 'panel') {
    const status = actions.find(({ id }) => id === requestId)?.status;
    return status === undefined || status === 'pending_approval' ? null : ENDED_WORDS[status];
  }
  const rejected = rejectionOf(interaction.elementId, offer, known);
  if (rejected !== null) return `${rejected.requestedBy.name} already rejected this proposal.`;
  const listed = offers.find(
    (candidate) => candidate.elementId === interaction.elementId && sameOffer(candidate, offer),
  );
  return listed?.blocked === 'already_requested' ? refusalOf(listed, actions) : null;
}
