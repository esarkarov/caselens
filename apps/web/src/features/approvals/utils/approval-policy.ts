import type { PolicyVersionSummary, Role } from '@caselens/contracts';

import { ROLE_WORDS } from '@/shared/constants/role-labels';
import { formatMinor } from '@/shared/utils/money';

import type { ApprovalRequest } from '../models/approval-request';

const APPROVER_ROLES: Readonly<Partial<Record<Role, readonly Role[]>>> = {
  tier2: ['tier2', 'manager'],
  manager: ['manager'],
};

const ROLE_BELOW: Readonly<Partial<Record<Role, Role>>> = { tier2: 'tier1', manager: 'tier2' };

function getApproverRoles(requiredRole: Role): readonly Role[] {
  return APPROVER_ROLES[requiredRole] ?? [requiredRole];
}

export function canApprove(role: Role, requiredRole: Role): boolean {
  return getApproverRoles(requiredRole).includes(role);
}

export function findPolicyOfRequest(
  policies: readonly PolicyVersionSummary[] | undefined,
  { actionId, requestedAt }: ApprovalRequest,
): PolicyVersionSummary | null {
  if (actionId !== 'issueRefund') return null;

  const activePolicy = policies?.find(({ status }) => status === 'active');
  if (activePolicy === undefined) return null;

  const isNewerThanRequest = Date.parse(activePolicy.createdAt) > Date.parse(requestedAt);
  return isNewerThanRequest ? null : activePolicy;
}

export function describeApprovers(requiredRole: Role): string {
  return getApproverRoles(requiredRole)
    .map((role) => ROLE_WORDS[role])
    .join(' or ');
}

export function describeApprovalNeed(
  { approval, refund }: ApprovalRequest,
  policy: PolicyVersionSummary | null,
): string {
  if (approval === null) return 'The server did not say who has to approve it.';

  const { requiredRole } = approval;
  const neededRole = ROLE_WORDS[requiredRole];
  const roleBelow = ROLE_BELOW[requiredRole];
  if (refund === null || policy === null || roleBelow === undefined) {
    return `Needs approval by ${neededRole}.`;
  }

  const limits = policy.limits.refundApprovalLimitMinor;
  const limitBelow = formatMinor(limits[roleBelow], refund.currency);
  const neededLimit = formatMinor(limits[requiredRole], refund.currency);
  return `${capitalize(ROLE_WORDS[roleBelow])} can refund up to ${limitBelow} per order in total. This request needs ${neededRole}, whose limit is ${neededLimit}.`;
}

function capitalize(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function describeEarlierRefunds({ refund, earlierRefunds }: ApprovalRequest): string | null {
  if (refund === null || earlierRefunds === null) return null;
  if (earlierRefunds.amountMinor === 0 || earlierRefunds.currency !== refund.currency) return null;

  const { currency } = refund;
  const earlierAmount = formatMinor(earlierRefunds.amountMinor, currency);
  const totalAmount = formatMinor(earlierRefunds.amountMinor + refund.amountMinor, currency);
  return `${earlierAmount} was already refunded or requested on this order. With this request it would be ${totalAmount}.`;
}
