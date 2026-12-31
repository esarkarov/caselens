import type { ApprovalDecisionRequest, ApprovalItem } from '@caselens/contracts';

/** The decision a person started and has not confirmed yet. */
export interface AskedDecision {
  readonly decision: ApprovalDecisionRequest['decision'];
  readonly item: ApprovalItem;
  readonly approvalId: string;
}
