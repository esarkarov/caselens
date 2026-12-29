import type { ActionRequest, Interaction, Surface } from '@caselens/contracts';

import { canonicalJson } from '@/entities/session/rules';

import type { Pending } from '../models/pending-request';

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
