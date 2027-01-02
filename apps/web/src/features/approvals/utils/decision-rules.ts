import type { ActionRecord, ApprovalItem } from '@caselens/contracts';

import type { DecisionStanding } from '../models/decision-standing';
import type { SignedInPerson } from '../models/signed-in-person';
import { canApprove } from './approver-rules';

type Approval = NonNullable<ActionRecord['approval']>;

/** By its status or by the given time: the server marks an expired approval only later. */
export const hasExpired = ({ status, expiresAt }: Approval, now: number): boolean =>
  status === 'expired' || Date.parse(expiresAt) <= now;

/** The approval of a request that no longer waits, or null. An expired one counts as decided. */
export const decidedApprovalOf = ({ approval }: ActionRecord): Approval | null =>
  approval !== null && approval.status !== 'pending' ? approval : null;

export function standingOf(
  { action }: ApprovalItem,
  person: SignedInPerson,
  settled: ReadonlySet<string>,
  now: number,
): DecisionStanding {
  const { approval } = action;
  if (approval === null) return { kind: 'closed', reason: 'no_approval' };
  if (settled.has(approval.id)) return { kind: 'closed', reason: 'already_answered' };
  if (hasExpired(approval, now)) return { kind: 'closed', reason: 'expired' };
  if (approval.status !== 'pending' || action.status !== 'pending_approval') {
    return { kind: 'closed', reason: 'already_decided' };
  }
  const { requiredRole } = approval;
  if (action.requestedBy.userId === person.userId) return { kind: 'own', requiredRole };
  return canApprove(person.role, requiredRole)
    ? { kind: 'open' }
    : { kind: 'reject_only', requiredRole };
}
