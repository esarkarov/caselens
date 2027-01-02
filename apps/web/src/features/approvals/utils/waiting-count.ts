import type { ListApprovalsResponse } from '@caselens/contracts';

import { isWholeList } from './queue-order';

interface PendingApprovalsState {
  readonly data: ListApprovalsResponse | undefined;
  readonly isError: boolean;
}

/**
 * Requests that wait for someone else to decide: the person's own are left out, because another
 * person must decide them. Shown only with a known answer above zero; a first page that is not the
 * whole list says "or more" with what that page holds, never a total it cannot know.
 */
export function waitingCountLabel(
  { data, isError }: PendingApprovalsState,
  userId: string | undefined,
): string | null {
  if (isError || data === undefined || userId === undefined) return null;
  const waiting = data.items.filter(({ action }) => action.requestedBy.userId !== userId).length;
  if (waiting === 0) return null;
  return isWholeList(data) ? String(waiting) : `${String(waiting)}+`;
}
