import type { ActionRef, ActionRequest, Interaction, Surface } from '@caselens/contracts';

import { canonicalJson } from '@/entities/session/rules';

import type { CommandDraft } from '../models/command-draft';
import type { Outcome } from '../models/command-outcome';
import type { Pending } from '../models/pending-request';
import { settlesOffer } from './explain-command';

/** The reason a person typed for a reject, or null for any other request. */
export const reasonOf = (request: Pending): string | null => {
  if (request.route !== 'agent' || request.interaction.event !== 'reject') return null;
  const { payload } = request.interaction;
  return payload !== null &&
    typeof payload === 'object' &&
    'reason' in payload &&
    typeof payload.reason === 'string'
    ? payload.reason
    : null;
};

export const rationaleOf = (surface: Surface, elementId: string): string | null => {
  const rationale = surface.elements[elementId]?.props['rationale'];
  return typeof rationale === 'string' ? rationale : null;
};

/** What the customer would get, or null for any other action. */
export const replyTextOf = ({ actionId, args }: ActionRef): string | null => {
  if (actionId !== 'sendReply') return null;
  const { body } = args;
  return typeof body === 'string' ? body : '';
};

export const sameRequest = (a: Omit<ActionRequest, 'idempotencyKey'>, b: ActionRequest): boolean =>
  a.surfaceId === b.surfaceId &&
  a.elementId === b.elementId &&
  a.surfaceRev === b.surfaceRev &&
  canonicalJson(a.args) === canonicalJson(b.args);

export const sameInteraction = (a: Interaction, b: Interaction): boolean =>
  a.surfaceId === b.surfaceId &&
  a.rev === b.rev &&
  a.elementId === b.elementId &&
  a.event === b.event &&
  canonicalJson(a.payload) === canonicalJson(b.payload);

/** The same request keeps its id, so the server can tell a repeat from a second request. */
export const withEarlierId = (
  draft: CommandDraft,
  previous: Pending | null,
  newId: () => string,
): Pending => {
  if (draft.route === 'agent') {
    return previous?.route === 'agent' && sameInteraction(previous.interaction, draft.interaction)
      ? {
          ...draft,
          interaction: { ...draft.interaction, clientEventId: previous.interaction.clientEventId },
        }
      : draft;
  }
  const idempotencyKey =
    previous?.route === 'action' && sameRequest(draft.body, previous.body)
      ? previous.body.idempotencyKey
      : newId();
  return { ...draft, body: { idempotencyKey, ...draft.body } };
};

/** The key of the offer that this outcome settles, or null. */
export const answeredKey = (request: Pending, outcome: Outcome): string | null =>
  settlesOffer(outcome) || (request.route === 'agent' && outcome.kind === 'reject_recorded')
    ? request.offerKey
    : null;
