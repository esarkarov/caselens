import type { ApprovalDecisionRequest } from '@caselens/contracts';

/** The decision on its way; until its answer and the fresh queue are there, no other is sent. */
export interface DecisionInFlight {
  readonly approvalId: string;
  readonly decision: ApprovalDecisionRequest['decision'];
}
