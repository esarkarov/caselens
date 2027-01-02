import type { ApprovalItem, ApprovalStatus, ListApprovalsResponse } from '@caselens/contracts';

/** False for a first page: the server has more requests than it lists. */
export const isWholeList = ({ nextCursor }: ListApprovalsResponse): boolean => nextCursor === null;

/**
 * The soonest expiry first, which only a whole list can say; of a first page, the server's order
 * stays.
 */
export function orderRequests(
  status: ApprovalStatus,
  approvalsPage: ListApprovalsResponse,
): readonly ApprovalItem[] {
  const { items } = approvalsPage;
  if (status !== 'pending' || !isWholeList(approvalsPage)) return items;
  const expiry = ({ action }: ApprovalItem) => Date.parse(action.approval?.expiresAt ?? '') || 0;
  return [...items].sort((a, b) => expiry(a) - expiry(b));
}
