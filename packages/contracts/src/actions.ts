import { z } from 'zod';

import { ActionRecordId, ApprovalId, SessionId, UserId } from './ids';
import { ActionId } from './interactions';
import { CurrencyCode } from './money';
import { Role } from './roles';
import { BoundedJsonObject, ElementId } from './surface';

export const ActionStatus = z.enum([
  'executing',
  'pending_approval',
  'executed',
  'denied',
  'rejected',
  'expired',
  'failed',
]);
export type ActionStatus = z.infer<typeof ActionStatus>;

export const ApprovalStatus = z.enum(['pending', 'approved', 'rejected', 'expired']);
export type ApprovalStatus = z.infer<typeof ApprovalStatus>;

export const ACTION_ARGS = {
  issueRefund: z.strictObject({
    orderId: z.string().min(1).max(64),
    amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    currency: CurrencyCode,
  }),
  sendReply: z.strictObject({ body: z.string().min(1).max(4000) }),
  escalateCase: z.strictObject({ reason: z.string().min(1).max(600) }),
  addNote: z.strictObject({ body: z.string().min(1).max(4000) }),
} as const satisfies Record<ActionId, z.ZodType>;

export const DenialReason = z.enum([
  'invalid_arguments',
  'unsupported_offer',
  'unknown_target',
  'currency_mismatch',
  'exceeds_refundable',
  'exceeds_every_limit',
  'requester_not_authorized',
]);
export type DenialReason = z.infer<typeof DenialReason>;

export const PersonRef = z.object({ userId: UserId, name: z.string() });
export type PersonRef = z.infer<typeof PersonRef>;

export const ActionRequest = z.strictObject({
  idempotencyKey: z.uuid(),
  surfaceId: ElementId,
  elementId: ElementId,
  args: BoundedJsonObject,
  surfaceRev: z.number().int().nonnegative(),
});
export type ActionRequest = z.infer<typeof ActionRequest>;

const Summary = z.string().max(500);
const Reason = z.string().max(500);

const ApprovalOfAction = z.object({
  id: ApprovalId,
  requiredRole: Role,
  status: ApprovalStatus,
  expiresAt: z.iso.datetime(),
  decidedBy: PersonRef.nullable(),
  decidedAt: z.iso.datetime().nullable(),
  reason: Reason.nullable(),
});

export const ActionRecord = z.object({
  id: ActionRecordId,
  sessionId: SessionId,
  elementId: ElementId,
  actionId: ActionId,
  args: BoundedJsonObject,
  status: ActionStatus,
  summary: Summary.nullable(),
  requestedBy: PersonRef,
  createdAt: z.iso.datetime(),
  executedAt: z.iso.datetime().nullable(),
  denialReason: DenialReason.nullable(),
  decisionReason: Reason.nullable(),
  approval: ApprovalOfAction.nullable(),
});
export type ActionRecord = z.infer<typeof ActionRecord>;

export const ActionResponse = z.object({ action: ActionRecord });
export type ActionResponse = z.infer<typeof ActionResponse>;

export const ActionOffer = z.object({
  elementId: ElementId,
  actionId: ActionId,
  args: BoundedJsonObject,
  summary: Summary.nullable(),
  requiredRole: Role.nullable(),
  blocked: z.union([DenialReason, z.enum(['already_requested', 'case_closed'])]).nullable(),
});
export type ActionOffer = z.infer<typeof ActionOffer>;

export const SessionActionsResponse = z.object({
  surfaceRev: z.number().int().nonnegative().nullable(),
  offers: z.array(ActionOffer),
  actions: z.array(ActionRecord),
});
export type SessionActionsResponse = z.infer<typeof SessionActionsResponse>;
