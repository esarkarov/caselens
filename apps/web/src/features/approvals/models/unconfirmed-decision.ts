import type { ApprovalDecisionRequest, ApprovalItem } from '@caselens/contracts';

/** The decision a person started and has not confirmed yet. */
export interface UnconfirmedDecision {
  readonly decision: ApprovalDecisionRequest['decision'];
  readonly approvalRequest: ApprovalItem;
  readonly approvalId: string;
}
