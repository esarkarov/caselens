import {
  ActionResponse,
  Case,
  ListApprovalsResponse,
  PAGE_LIMIT_MAX,
  SessionActionsResponse,
  type ApprovalDecisionRequest,
  type ApprovalStatus,
} from '@caselens/contracts';

import { apiGet, apiSend } from '@/shared/api-client';

export const approvalsApi = {
  getApprovals(status: ApprovalStatus, signal: AbortSignal): Promise<ListApprovalsResponse> {
    const parameters = new URLSearchParams({ limit: String(PAGE_LIMIT_MAX) });
    if (status !== 'pending') parameters.set('status', status);
    return apiGet(`/approvals?${parameters.toString()}`, ListApprovalsResponse, { signal });
  },

  submitDecision(approvalId: string, decision: ApprovalDecisionRequest): Promise<ActionResponse> {
    const path = `/approvals/${encodeURIComponent(approvalId)}/decision` as const;
    return apiSend('POST', path, decision, ActionResponse);
  },

  getSessionActions(sessionId: string): Promise<SessionActionsResponse> {
    return apiGet(`/sessions/${encodeURIComponent(sessionId)}/actions`, SessionActionsResponse);
  },

  getCase(caseId: string): Promise<Case> {
    return apiGet(`/cases/${encodeURIComponent(caseId)}`, Case);
  },
};
