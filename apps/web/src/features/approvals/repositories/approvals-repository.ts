import type { ApprovalDecisionRequest, ApprovalStatus } from '@caselens/contracts';

import { approvalsApi } from '../api/approvals-api';
import { mapApprovalsPage } from '../mappers/approval-request-mapper';
import {
  mapActionRecordToOutcome,
  mapConflictToOutcome,
  mapErrorToOutcome,
} from '../mappers/decision-outcome-mapper';
import type { ApprovalRequest, ApprovalsPage } from '../models/approval-request';
import type { DecisionOutcome } from '../models/decision';

export const approvalsRepository = {
  async getApprovals(status: ApprovalStatus, signal: AbortSignal): Promise<ApprovalsPage> {
    const response = await approvalsApi.getApprovals(status, signal);
    return mapApprovalsPage(response);
  },

  async submitDecision(
    approvalRequest: ApprovalRequest,
    decision: ApprovalDecisionRequest,
  ): Promise<DecisionOutcome> {
    const { approval } = approvalRequest;
    if (approval === null) return { kind: 'not_decidable' };

    try {
      const { action } = await approvalsApi.submitDecision(approval.id, decision);
      return mapActionRecordToOutcome(action);
    } catch (error) {
      const outcome = mapErrorToOutcome(error);
      if (outcome === 'conflict') return await readConflictOutcome(approvalRequest);
      return outcome;
    }
  },
};

async function readConflictOutcome(approvalRequest: ApprovalRequest): Promise<DecisionOutcome> {
  try {
    const [sessionActions, currentCase] = await Promise.all([
      approvalsApi.getSessionActions(approvalRequest.sessionId),
      approvalsApi.getCase(approvalRequest.caseId),
    ]);
    return mapConflictToOutcome(approvalRequest, sessionActions, currentCase, Date.now());
  } catch {
    return { kind: 'not_decidable' };
  }
}
