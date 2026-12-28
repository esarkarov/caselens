import type { ApprovalStatus } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';

import { approvalsQuery, isRefused } from '../api/approvals';

export const POLL_INTERVAL_MS = 10_000;

/** The oldest approvals of one status, read again every 10 seconds while the page is visible. */
export const useApprovals = (status: ApprovalStatus) =>
  useQuery({
    ...approvalsQuery(status),
    refetchInterval: (query) => (isRefused(query.state.error) ? false : POLL_INTERVAL_MS),
  });
