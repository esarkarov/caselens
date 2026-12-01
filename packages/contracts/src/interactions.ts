import { z } from 'zod';

import { BoundedJsonObject, BoundedJsonValue, ElementId } from './surface';

export const ACTION_IDS = ['issueRefund', 'sendReply', 'escalateCase', 'addNote'] as const;

export const ActionId = z.enum(ACTION_IDS);
export type ActionId = z.infer<typeof ActionId>;

export const ActionRef = z.strictObject({
  actionId: ActionId,
  args: BoundedJsonObject,
});
export type ActionRef = z.infer<typeof ActionRef>;

export const EVENT_ROUTES = ['local', 'data', 'agent', 'action'] as const;

export const EventRoute = z.enum(EVENT_ROUTES);
export type EventRoute = z.infer<typeof EventRoute>;

export const DispatchRoute = z.enum(['data', 'agent', 'action']);
export type DispatchRoute = z.infer<typeof DispatchRoute>;

export const EventName = z.string().regex(/^[a-z][A-Za-z]{0,31}$/);

export const Interaction = z.strictObject({
  surfaceId: ElementId,
  rev: z.number().int().nonnegative(),
  elementId: ElementId,
  event: EventName,
  route: DispatchRoute,
  payload: BoundedJsonValue,
  clientEventId: z.uuid(),
});
export type Interaction = z.infer<typeof Interaction>;
