import type { ActionRecord, ApprovalItem, PolicyVersionSummary, Role } from '@caselens/contracts';

import { ROLE_WORDS } from '@/shared/constants/role-labels';
import { formatMinor } from '@/shared/utils/money';

import { refundRequestOf } from './refund-request';

/** The approver roles that cover what `required` covers, as the server's rules order them. */
const DECIDERS: Readonly<Partial<Record<Role, readonly Role[]>>> = {
  tier2: ['tier2', 'manager'],
  manager: ['manager'],
};

/** The role whose limit is the last one below that of the needed role. */
const ROLE_BELOW: Readonly<Partial<Record<Role, Role>>> = { tier2: 'tier1', manager: 'tier2' };

const decidersOf = (required: Role): readonly Role[] => DECIDERS[required] ?? [required];

/** "a tier 2 agent or a manager". */
export const deciderWords = (required: Role): string =>
  decidersOf(required)
    .map((role) => ROLE_WORDS[role])
    .join(' or ');

export const mayApprove = (role: Role, required: Role): boolean =>
  decidersOf(required).includes(role);

/**
 * The active policy, if it can be the one the request was made under. The response does not name
 * that version, so a version created after the request is taken as another one.
 */
export const policyOfRequest = (
  policies: readonly PolicyVersionSummary[] | undefined,
  { createdAt }: ActionRecord,
): PolicyVersionSummary | null => {
  const active = policies?.find(({ status }) => status === 'active');
  return active !== undefined && Date.parse(active.createdAt) <= Date.parse(createdAt)
    ? active
    : null;
};

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Why a waiting request needs approval. The needed role is the server's; nothing is compared. */
export function needOf({ action }: ApprovalItem, policy: PolicyVersionSummary | null): string {
  const required = action.approval?.requiredRole;
  if (required === undefined) return 'The server did not say who has to approve it.';
  const refund = refundRequestOf(action);
  const below = ROLE_BELOW[required];
  if (refund === null || policy === null || below === undefined) {
    return `Needs approval by ${ROLE_WORDS[required]}.`;
  }
  const limitOf = (role: Role) =>
    formatMinor(policy.limits.refundApprovalLimitMinor[role], refund.currency);
  return `${capitalized(ROLE_WORDS[below])} can refund up to ${limitOf(below)} per order in total. This request needs ${ROLE_WORDS[required]}, whose limit is ${limitOf(required)}.`;
}

/**
 * The earlier refunds of the order, or null without any. The server's sum also holds refunds that
 * still wait or are being carried out, so the words do not call all of it refunded.
 */
export function earlierRefundsText({ action, earlierRefunds }: ApprovalItem): string | null {
  const refund = refundRequestOf(action);
  if (refund === null || earlierRefunds === undefined || earlierRefunds.amountMinor === 0) {
    return null;
  }
  const { amountMinor, currency } = earlierRefunds;
  if (currency !== refund.currency) return null;
  return `${formatMinor(amountMinor, currency)} was already refunded or requested on this order. With this request it would be ${formatMinor(amountMinor + refund.amountMinor, currency)}.`;
}
