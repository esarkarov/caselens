import { ActionRef, type Surface } from '@caselens/contracts';

import { canonicalJson } from './canonical-json';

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
