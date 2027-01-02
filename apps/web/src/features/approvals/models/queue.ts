import type { ApprovalStatus } from '@caselens/contracts';

import type { ApprovalRequest, ApprovalsPage } from './approval-request';
import type { DecisionKind, DecisionOutcome, DecisionStanding } from './decision';

export type QueueTab = Readonly<{
  status: ApprovalStatus;
  label: string;
  listLabel: string;
  emptyTitle: string;
  emptyDetail: string;
}>;

export type LoadProblem = Readonly<{
  error: unknown;
  onRetry: () => void;
  isRetrying?: boolean;
}>;

export type QueueReading = Readonly<{
  approvalsPage: ApprovalsPage | undefined;
  problem: LoadProblem | null;
  readAt: number;
}>;

export type QueueRow = Readonly<{
  approvalRequest: ApprovalRequest;
  standing: DecisionStanding;
}>;

export type UnconfirmedDecision = Readonly<{
  approvalRequest: ApprovalRequest;
  kind: DecisionKind;
}>;

export type DecisionInFlight = Readonly<{
  requestId: string;
  kind: DecisionKind;
}>;

export type DecisionNotice = Readonly<{
  id: number;
  outcome: DecisionOutcome;
  approvalRequest: ApprovalRequest;
  typedReason: string | null;
}>;
