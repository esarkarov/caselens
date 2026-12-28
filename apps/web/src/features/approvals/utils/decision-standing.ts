import type { ApprovalItem, Principal } from '@caselens/contracts';

import { mayApprove } from './approval-need';

export type Person = Pick<Principal, 'userId' | 'role'>;

/** What this person can do with a waiting request, for the controls only: the server decides. */
export type DecisionStanding =
  | { readonly kind: 'open' }
  /** Below the needed role: any approver may still reject (ADR 0013, amendment of slice S5). */
  | { readonly kind: 'reject_only' }
  | { readonly kind: 'own' }
  | { readonly kind: 'closed'; readonly why: string };

export function standingOf(
  { action }: ApprovalItem,
  person: Person,
  settled: ReadonlySet<string>,
  now: number,
): DecisionStanding {
  const { approval } = action;
  if (approval === null) return { kind: 'closed', why: 'This request has no approval to decide.' };
  if (settled.has(approval.id)) {
    return { kind: 'closed', why: 'The server already answered for this request.' };
  }
  if (approval.status === 'expired' || Date.parse(approval.expiresAt) <= now) {
    return { kind: 'closed', why: 'Expired. It can no longer be decided.' };
  }
  if (approval.status !== 'pending' || action.status !== 'pending_approval') {
    return { kind: 'closed', why: 'Already decided.' };
  }
  if (action.requestedBy.userId === person.userId) return { kind: 'own' };
  return mayApprove(person.role, approval.requiredRole)
    ? { kind: 'open' }
    : { kind: 'reject_only' };
}
