import type { ApprovalItem, ApprovalStatus, ListApprovalsResponse } from '@caselens/contracts';

/**
 * The soonest expiry first, which only a whole list can say; of a first page, the server's order
 * stays.
 */
export function orderRequests(
  status: ApprovalStatus,
  { items, nextCursor }: ListApprovalsResponse,
): readonly ApprovalItem[] {
  if (status !== 'pending' || nextCursor !== null) return items;
  const expiry = ({ action }: ApprovalItem) => Date.parse(action.approval?.expiresAt ?? '') || 0;
  return [...items].sort((a, b) => expiry(a) - expiry(b));
}
