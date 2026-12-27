import { z } from 'zod';

import { ActionRecord, ApprovalStatus } from './actions';
import { ApprovalId, CaseId } from './ids';
import { Money } from './money';
import { PageQuery, pageOf } from './pagination';

const DecisionReason = z.string().trim().min(1).max(500);

export const ListApprovalsQuery = PageQuery.extend({
  status: ApprovalStatus.default('pending'),
});
export type ListApprovalsQuery = z.infer<typeof ListApprovalsQuery>;

export const ApprovalItem = z.object({
  caseId: CaseId,
  caseRef: z.string(),
  action: ActionRecord,
  /**
   * Refund approvals only: the other refunds on the same order that the limit check counts, which
   * are those done, being carried out or waiting for approval. This request is not in it.
   */
  earlierRefunds: Money.optional(),
});
export type ApprovalItem = z.infer<typeof ApprovalItem>;

export const ListApprovalsResponse = pageOf(ApprovalItem);
export type ListApprovalsResponse = z.infer<typeof ListApprovalsResponse>;

export const ApprovalParams = z.object({ approvalId: ApprovalId });
export type ApprovalParams = z.infer<typeof ApprovalParams>;

export const ApprovalDecisionRequest = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('approve'), reason: DecisionReason.optional() }),
  z.strictObject({ decision: z.literal('reject'), reason: DecisionReason }),
]);
export type ApprovalDecisionRequest = z.infer<typeof ApprovalDecisionRequest>;
