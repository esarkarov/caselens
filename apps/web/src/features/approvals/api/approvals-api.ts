import {
  ActionResponse,
  Case,
  ListApprovalsResponse,
  PAGE_LIMIT_MAX,
  SessionActionsResponse,
  type ApprovalDecisionRequest,
  type ApprovalStatus,
} from '@caselens/contracts';

import { httpClient } from '@/shared/api';

export const approvalsApi = {
  getApprovals(status: ApprovalStatus, signal: AbortSignal): Promise<ListApprovalsResponse> {
    const parameters = new URLSearchParams({ limit: String(PAGE_LIMIT_MAX) });
    if (status !== 'pending') parameters.set('status', status);
    return httpClient.get(`/approvals?${parameters.toString()}`, ListApprovalsResponse, { signal });
  },

  submitDecision(approvalId: string, decision: ApprovalDecisionRequest): Promise<ActionResponse> {
    const path = `/approvals/${encodeURIComponent(approvalId)}/decision` as const;
    return httpClient.post(path, decision, ActionResponse);
  },

  getSessionActions(sessionId: string): Promise<SessionActionsResponse> {
    return httpClient.get(
      `/sessions/${encodeURIComponent(sessionId)}/actions`,
      SessionActionsResponse,
    );
  },

  getCase(caseId: string): Promise<Case> {
    return httpClient.get(`/cases/${encodeURIComponent(caseId)}`, Case);
  },
};
