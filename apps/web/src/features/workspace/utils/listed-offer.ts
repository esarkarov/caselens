import type { ActionOffer, ActionRef, SessionActionsResponse } from '@caselens/contracts';

import { sameOffer } from '@/entities/session/rules';

/**
 * What a read of the session's actions lists for exactly this offer of the card, or null. It does
 * not look at the revision of the view: a caller that depends on it checks it first.
 */
export const listedOffer = (
  known: SessionActionsResponse | undefined,
  elementId: string,
  offer: ActionRef,
): ActionOffer | null =>
  known?.offers.find(
    (candidate) => candidate.elementId === elementId && sameOffer(candidate, offer),
  ) ?? null;
