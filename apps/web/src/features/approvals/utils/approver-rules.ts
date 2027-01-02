import type { ActionRecord, PolicyVersionSummary, Role } from '@caselens/contracts';

/** The approver roles that cover what the needed role covers, as the server's rules order them. */
const APPROVER_ROLES: Readonly<Partial<Record<Role, readonly Role[]>>> = {
  tier2: ['tier2', 'manager'],
  manager: ['manager'],
};

const ROLE_BELOW: Readonly<Partial<Record<Role, Role>>> = { tier2: 'tier1', manager: 'tier2' };

export const approverRolesFor = (requiredRole: Role): readonly Role[] =>
  APPROVER_ROLES[requiredRole] ?? [requiredRole];

export const canApprove = (role: Role, requiredRole: Role): boolean =>
  approverRolesFor(requiredRole).includes(role);

/** The role whose limit is the last one below that of the needed role. */
export const roleBelow = (requiredRole: Role): Role | undefined => ROLE_BELOW[requiredRole];

/**
 * The active policy, if it can be the one the request was made under. Only refunds have limits, so
 * any other action has none. The response does not name the version of a request, so a version
 * created after the request is taken as another one.
 */
export const policyOfRequest = (
  policies: readonly PolicyVersionSummary[] | undefined,
  { actionId, createdAt }: ActionRecord,
): PolicyVersionSummary | null => {
  if (actionId !== 'issueRefund') return null;
  const active = policies?.find(({ status }) => status === 'active');
  return active !== undefined && Date.parse(active.createdAt) <= Date.parse(createdAt)
    ? active
    : null;
};
