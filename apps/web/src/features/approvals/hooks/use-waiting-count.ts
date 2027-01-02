import { useQuery } from '@tanstack/react-query';

import { approvalsQuery } from '../api/approvals';
import { waitingCountLabel } from '../utils/waiting-count';

/** The same query and cache, never polled: it follows what the page or a reload brings. */
export function useWaitingCount(userId: string | undefined): string | null {
  const pending = useQuery(approvalsQuery('pending'));
  return waitingCountLabel(pending, userId);
}
