import {
  ActionResponse,
  Case,
  ListApprovalsResponse,
  PAGE_LIMIT_MAX,
  SessionActionsResponse,
  type ApprovalDecisionRequest,
} from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';

import { ApiError, apiGet, apiSend } from '@/shared/api-client';

export const POLL_INTERVAL_MS = 10_000;

export const approvalKeys = {
  pending: () => ['approvals', 'pending'] as const,
};

/** Signed out, or a role the queue is not for; asking again would answer the same. */
export const isRefused = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

/** The oldest pending approvals, read again every 10 seconds while the page is visible. */
export const usePendingApprovals = () =>
  useQuery({
    queryKey: approvalKeys.pending(),
    queryFn: ({ signal }) =>
      apiGet(`/approvals?limit=${String(PAGE_LIMIT_MAX)}`, ListApprovalsResponse, { signal }),
    staleTime: 0,
    refetchInterval: (query) => (isRefused(query.state.error) ? false : POLL_INTERVAL_MS),
  });

export const decideApproval = (approvalId: string, request: ApprovalDecisionRequest) =>
  apiSend('POST', `/approvals/${encodeURIComponent(approvalId)}/decision`, request, ActionResponse);

export const readSessionActions = (sessionId: string) =>
  apiGet(`/sessions/${encodeURIComponent(sessionId)}/actions`, SessionActionsResponse);

export const readCase = (caseId: string) => apiGet(`/cases/${encodeURIComponent(caseId)}`, Case);
