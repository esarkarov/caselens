import type { ApprovalStatus } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';

import { approvalsRepository } from '../repositories/approvals-repository';
import { isAccessRefused } from '../utils/queue';

export const POLL_INTERVAL_MS = 10_000;

export const approvalKeys = {
  all: () => ['approvals'] as const,
  list: (status: ApprovalStatus) => ['approvals', status] as const,
};

type UseApprovalsQueryOptions = Readonly<{
  isPolling?: boolean;
}>;

export function useApprovalsQuery(
  status: ApprovalStatus,
  { isPolling = false }: UseApprovalsQueryOptions = {},
) {
  return useQuery({
    queryKey: approvalKeys.list(status),
    queryFn: ({ signal }) => approvalsRepository.getApprovals(status, signal),
    staleTime: 0,
    refetchInterval: ({ state }) => {
      if (!isPolling || isAccessRefused(state.error)) return false;
      return POLL_INTERVAL_MS;
    },
  });
}
