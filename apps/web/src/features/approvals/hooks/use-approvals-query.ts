import type { ApprovalStatus } from '@caselens/contracts';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { approvalsRepository } from '../repositories/approvals-repository';
import { isAccessRefused } from '../utils/queue';

export const POLL_INTERVAL_MS = 10_000;

export const approvalKeys = {
  all: () => ['approvals'] as const,
  list: (status: ApprovalStatus) => ['approvals', status] as const,
};

function approvalsQueryOptions(status: ApprovalStatus) {
  return queryOptions({
    queryKey: approvalKeys.list(status),
    queryFn: ({ signal }) => approvalsRepository.getApprovals(status, signal),
    staleTime: 0,
  });
}

type UseApprovalsQueryOptions = Readonly<{
  isPolling?: boolean;
}>;

export function useApprovalsQuery(
  status: ApprovalStatus,
  { isPolling = false }: UseApprovalsQueryOptions = {},
) {
  return useQuery({
    ...approvalsQueryOptions(status),
    refetchInterval: ({ state }) => {
      if (!isPolling || isAccessRefused(state.error)) return false;
      return POLL_INTERVAL_MS;
    },
  });
}
