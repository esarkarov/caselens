import type {
  ActionId,
  ApprovalStatus,
  CurrencyCode,
  Money,
  PersonRef,
  Role,
} from '@caselens/contracts';

import type { DecisionOutcome } from './decision';

export type RefundRequest = Readonly<{
  orderId: string;
  amountMinor: number;
  currency: CurrencyCode;
}>;

type StoredRequest = Readonly<{
  id: string;
  actionId: ActionId;
  sessionId: string;
  caseId: string;
  caseReference: string;
  summary: string | null;
  refund: RefundRequest | null;
  earlierRefunds: Money | null;
  requestedBy: PersonRef;
  requestedAt: string;
  isWaiting: boolean;
  decidedBy: PersonRef | null;
  decidedAt: string | null;
  decisionReason: string | null;
  isWithdrawn: boolean;
  outcome: DecisionOutcome | null;
}>;

export type StoredApproval = Readonly<{
  approvalId: string;
  approvalStatus: ApprovalStatus;
  requiredRole: Role;
  expiresAt: string;
}>;

export type MissingApproval = Readonly<{
  approvalId: null;
  approvalStatus: null;
  requiredRole: null;
  expiresAt: null;
}>;

export type ApprovalRequest = StoredRequest & (StoredApproval | MissingApproval);

export type ApprovalsPage = Readonly<{
  requests: readonly ApprovalRequest[];
  isComplete: boolean;
}>;
