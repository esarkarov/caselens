import type { ApprovalItem, PolicyVersionSummary, Role } from '@caselens/contracts';

import { ROLE_WORDS } from '@/shared/constants/role-labels';
import { formatMinor } from '@/shared/utils/money';

import { approverRolesFor, roleBelow } from './approver-rules';
import { parseRefundRequest } from './refund-request';

/** "a tier 2 agent or a manager". */
export const approverLabel = (requiredRole: Role): string =>
  approverRolesFor(requiredRole)
    .map((role) => ROLE_WORDS[role])
    .join(' or ');

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Why a waiting request needs approval. The needed role is the server's; nothing is compared. */
export function describeApprovalNeed(
  { action }: ApprovalItem,
  policy: PolicyVersionSummary | null,
): string {
  const requiredRole = action.approval?.requiredRole;
  if (requiredRole === undefined) return 'The server did not say who has to approve it.';
  const refund = parseRefundRequest(action);
  const below = roleBelow(requiredRole);
  if (refund === null || policy === null || below === undefined) {
    return `Needs approval by ${ROLE_WORDS[requiredRole]}.`;
  }
  const limitOf = (role: Role) =>
    formatMinor(policy.limits.refundApprovalLimitMinor[role], refund.currency);
  return `${capitalized(ROLE_WORDS[below])} can refund up to ${limitOf(below)} per order in total. This request needs ${ROLE_WORDS[requiredRole]}, whose limit is ${limitOf(requiredRole)}.`;
}

/**
 * The earlier refunds of the order, or null without any. The server's sum also holds refunds that
 * still wait or are being carried out, so the words do not call all of it refunded.
 */
export function describeEarlierRefunds({ action, earlierRefunds }: ApprovalItem): string | null {
  const refund = parseRefundRequest(action);
  if (refund === null || earlierRefunds === undefined || earlierRefunds.amountMinor === 0) {
    return null;
  }
  const { amountMinor, currency } = earlierRefunds;
  if (currency !== refund.currency) return null;
  return `${formatMinor(amountMinor, currency)} was already refunded or requested on this order. With this request it would be ${formatMinor(amountMinor + refund.amountMinor, currency)}.`;
}
