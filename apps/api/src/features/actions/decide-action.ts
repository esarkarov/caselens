import type { CaseStatus, DenialReason, Role, RoleLimits } from '@caselens/contracts';

import type { CaseOrder } from '../cases';
import { validateOffer, type StoredOffer, type ValidatedAction } from './registry';

const APPROVER_ROLES = ['tier2', 'manager'] as const;

/** The limits used while an organization has no active policy: nothing is allowed. */
export const NO_LIMITS: RoleLimits = { tier1: 0, tier2: 0, manager: 0, admin: 0 };

export type ApproverRole = (typeof APPROVER_ROLES)[number];

export const isApproverRole = (role: Role): role is ApproverRole =>
  (APPROVER_ROLES as readonly Role[]).includes(role);

/** An approver decides only a request whose cumulative refund total their own limit covers. */
export const canDecideApproval = (role: Role, limits: RoleLimits, totalMinor: number): boolean =>
  isApproverRole(role) && totalMinor <= limits[role];

export interface DecisionInput {
  readonly caseStatus: CaseStatus;
  readonly role: Role;
  readonly offer: StoredOffer;
  readonly order: CaseOrder | null;
  /** Live and executed refunds on the same order, this request excluded. */
  readonly committedRefundMinor: number;
  readonly limits: RoleLimits;
}

export type Decision =
  | { readonly outcome: 'blocked'; readonly reason: 'case_closed' }
  | {
      readonly outcome: 'denied';
      readonly reason: DenialReason;
      readonly action: ValidatedAction | null;
    }
  | {
      readonly outcome: 'pending_approval';
      readonly requiredRole: ApproverRole;
      readonly action: ValidatedAction;
    }
  | { readonly outcome: 'execute'; readonly action: ValidatedAction };

export function decideAction(input: DecisionInput): Decision {
  if (input.caseStatus === 'closed') return { outcome: 'blocked', reason: 'case_closed' };

  const validation = validateOffer(input.offer, input.order);
  if (!validation.ok) return { outcome: 'denied', reason: validation.reason, action: null };
  const { action } = validation;
  if (action.actionId !== 'issueRefund') return { outcome: 'execute', action };

  const total = input.committedRefundMinor + action.args.amountMinor;
  if (input.order === null || total > input.order.totalMinor) {
    return { outcome: 'denied', reason: 'exceeds_refundable', action };
  }
  if (total <= input.limits[input.role]) return { outcome: 'execute', action };
  const requiredRole = APPROVER_ROLES.find((role) => total <= input.limits[role]);
  return requiredRole === undefined
    ? { outcome: 'denied', reason: 'exceeds_every_limit', action }
    : { outcome: 'pending_approval', requiredRole, action };
}
