import {
  ActionId,
  ActionRecordId,
  ApprovalId,
  BoundedJsonObject,
  DenialReason,
  PolicyVersionId,
  Role,
  RunErrorCode,
  RunPhase,
  RunStatus,
  type JsonObject,
} from '@caselens/contracts';
import { z } from 'zod';

const RefusalCode = z.string().regex(/^[a-z_]{1,64}$/);
const MinorAmount = z.number().int().nonnegative();

const ApprovalTerms = z.object({
  actionId: ActionId,
  requiredRole: Role.nullable(),
  committedRefundMinor: MinorAmount.nullable(),
  policy: z.object({
    versionId: PolicyVersionId.nullable(),
    refundApprovalLimitMinor: z.partialRecord(Role, MinorAmount),
  }),
});

/**
 * What a reader may see of each audit type. Keys the model chose, the model name, token counts and
 * cost are left out on purpose (ADR 0011; ADR 0013, decision 3). A type without an entry here shows
 * no details.
 */
const READABLE_DETAILS: ReadonlyMap<string, z.ZodObject> = new Map<string, z.ZodObject>([
  [
    'run.ended',
    z.object({
      status: RunStatus,
      errorCode: RunErrorCode.nullable(),
      phase: RunPhase.nullable().optional(),
    }),
  ],
  ['run.retried', z.object({ resumedFrom: RunPhase.nullable() })],
  ['action.requested', z.object({ actionId: ActionId })],
  ['action.executed', z.object({ actionId: ActionId })],
  ['action.failed', z.object({ actionId: ActionId })],
  [
    'action.denied',
    z.object({
      actionId: ActionId,
      reason: DenialReason,
      policyVersionId: PolicyVersionId.nullable(),
      stage: z.literal('approval').optional(),
    }),
  ],
  ['action.not_offered', z.object({ reason: RefusalCode })],
  [
    'action.rejected',
    z.object({ actionId: ActionId, approvalId: ApprovalId, by: z.literal('requester') }),
  ],
  ['action.declined', z.object({ actionId: ActionId })],
  ['auth.signed_in', z.object({})],
  ['member.role_changed', z.object({ from: Role, to: Role })],
  [
    'member.role_change_refused',
    z.object({
      reason: z.enum(['not_admin', 'last_admin', 'own_role']),
      from: Role.optional(),
      to: Role,
    }),
  ],
  ['approval.requested', ApprovalTerms],
  ['approval.approved', ApprovalTerms],
  ['approval.rejected', z.object({ actionId: ActionId })],
  ['approval.expired', z.object({ actionRecordId: ActionRecordId })],
  [
    'approval.refused',
    z.object({
      actionId: ActionId,
      decision: z.enum(['approve', 'reject']),
      reason: RefusalCode,
    }),
  ],
]);

export function readableDetails(type: string, details: JsonObject): BoundedJsonObject {
  const parsed = READABLE_DETAILS.get(type)?.safeParse(details);
  return parsed?.success ? BoundedJsonObject.parse(parsed.data) : {};
}
