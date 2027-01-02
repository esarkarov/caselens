import {
  ActionResponse,
  Case,
  ListApprovalsResponse,
  PAGE_LIMIT_MAX,
  SessionActionsResponse,
  type ApprovalDecisionRequest,
  type ApprovalStatus,
} from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { ApiError, apiGet, apiSend } from '@/shared/api-client';

export const approvalKeys = {
  all: () => ['approvals'] as const,
  list: (status: ApprovalStatus) => ['approvals', status] as const,
};

/** Signed out, or a role the queue is not for; asking again would answer the same. */
export const isAccessRefused = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

/** Refused for the role only: the session goes on, so private text of the person may stay. */
export const isRoleRefused = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 403;

export const approvalsQuery = (status: ApprovalStatus) =>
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

export const decideApproval = (approvalId: string, decisionRequest: ApprovalDecisionRequest) =>
  apiSend(
    'POST',
    `/approvals/${encodeURIComponent(approvalId)}/decision`,
    decisionRequest,
    ActionResponse,
  );

export const readSessionActions = (sessionId: string) =>
  apiGet(`/sessions/${encodeURIComponent(sessionId)}/actions`, SessionActionsResponse);

export const readCase = (caseId: string) => apiGet(`/cases/${encodeURIComponent(caseId)}`, Case);
