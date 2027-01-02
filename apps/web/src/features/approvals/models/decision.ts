import type {
  ApprovalDecisionRequest,
  ApprovalStatus,
  DenialReason,
  Principal,
  Role,
} from '@caselens/contracts';

export type DecisionKind = ApprovalDecisionRequest['decision'];

export type SignedInPerson = Readonly<Pick<Principal, 'userId' | 'role'>>;

export type ClosedReason = 'no_approval' | 'already_answered' | 'expired' | 'already_decided';

export type DecisionStanding = Readonly<
  | { kind: 'open' }
  | { kind: 'reject_only'; requiredRole: Role }
  | { kind: 'own'; requiredRole: Role }
  | { kind: 'closed'; reason: ClosedReason }
>;

export type PlainOutcomeKind =
  | 'sending'
  | 'executed'
  | 'executing'
  | 'failed'
  | 'rejected'
  | 'self_approval'
  | 'approver_limit'
  | 'refused'
  | 'forbidden'
  | 'not_verified'
  | 'signed_out'
  | 'gone'
  | 'invalid'
  | 'expired'
  | 'closed'
  | 'not_decidable';

export type UnknownOutcomeKind = 'result_not_known' | 'server_error' | 'unexpected' | 'unreached';

export type DecisionOutcome = Readonly<
  | { kind: PlainOutcomeKind }
  | { kind: UnknownOutcomeKind }
  | { kind: 'denied'; reason: DenialReason | null }
  | {
      kind: 'already_decided';
      decision: Extract<ApprovalStatus, 'approved' | 'rejected'>;
      by: string | null;
    }
  | { kind: 'rate_limited'; wait: string }
>;
