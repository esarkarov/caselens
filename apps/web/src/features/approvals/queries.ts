import {
  ActionResponse,
  Case,
  ListApprovalsResponse,
  PAGE_LIMIT_MAX,
  SessionActionsResponse,
  type ApprovalDecisionRequest,
  type ApprovalStatus,
} from '@caselens/contracts';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { ApiError, apiGet, apiSend } from '@/shared/api-client';

import { waitingCount } from './waiting-count';

export const POLL_INTERVAL_MS = 10_000;

export const approvalKeys = {
  all: () => ['approvals'] as const,
  list: (status: ApprovalStatus) => ['approvals', status] as const,
};

/** Signed out, or a role the queue is not for; asking again would answer the same. */
export const isRefused = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

const approvalsQuery = (status: ApprovalStatus) =>
  queryOptions({
    queryKey: approvalKeys.list(status),
    queryFn: ({ signal }) =>
      apiGet(
        `/approvals?limit=${String(PAGE_LIMIT_MAX)}${status === 'pending' ? '' : `&status=${status}`}`,
        ListApprovalsResponse,
        { signal },
      ),
    staleTime: 0,
  });

/** The oldest approvals of one status, read again every 10 seconds while the page is visible. */
export const useApprovals = (status: ApprovalStatus) =>
  useQuery({
    ...approvalsQuery(status),
    refetchInterval: (query) => (isRefused(query.state.error) ? false : POLL_INTERVAL_MS),
  });

/** The same query and cache, never polled: it follows what the page or a reload brings. */
export function useWaitingCount(userId: string | undefined): string | null {
  const pending = useQuery(approvalsQuery('pending'));
  return waitingCount(pending, userId);
}

export const decideApproval = (approvalId: string, request: ApprovalDecisionRequest) =>
  apiSend('POST', `/approvals/${encodeURIComponent(approvalId)}/decision`, request, ActionResponse);

export const readSessionActions = (sessionId: string) =>
  apiGet(`/sessions/${encodeURIComponent(sessionId)}/actions`, SessionActionsResponse);

export const readCase = (caseId: string) => apiGet(`/cases/${encodeURIComponent(caseId)}`, Case);
