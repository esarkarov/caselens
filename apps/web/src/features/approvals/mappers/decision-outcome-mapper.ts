import type { ActionRecord, Case, SessionActionsResponse } from '@caselens/contracts';

import { classifyApiError } from '@/shared/api';
import { describeWaitingTime } from '@/shared/utils/waiting-time';

import type { ApprovalRequest } from '../models/approval-request';
import type { DecisionOutcome } from '../models/decision';
import { hasExpired } from '../utils/decision';

export function mapActionRecordToOutcome(action: ActionRecord): DecisionOutcome {
  switch (action.status) {
    case 'executed':
    case 'executing':
    case 'failed':
    case 'rejected':
    case 'expired':
      return { kind: action.status };
    case 'denied':
      return { kind: 'denied', reason: action.denialReason };
    case 'pending_approval':
      return { kind: 'refused' };
  }
}

export function mapErrorToOutcome(error: unknown): DecisionOutcome | 'conflict' {
  const classification = classifyApiError(error);

  switch (classification.kind) {
    case 'invalid':
    case 'not_verified':
    case 'forbidden':
    case 'server_error':
      return { kind: classification.kind };
    case 'contract_broken':
      return { kind: 'server_error' };
    case 'unavailable':
      return { kind: 'result_not_known' };
    case 'aborted':
    case 'unreachable':
    case 'unexpected_status':
      return { kind: 'unreached' };
    case 'rate_limited':
      return { kind: 'rate_limited', wait: describeWaitingTime(classification.retryAfterSeconds) };
    case 'unauthenticated':
      return { kind: 'signed_out' };
    case 'action_denied':
      return mapDenialToOutcome(classification.reason);
    case 'not_found':
      return { kind: 'gone' };
    case 'conflict':
      return 'conflict';
  }
}

function mapDenialToOutcome(reason: string | null): DecisionOutcome {
  if (reason === 'self_approval' || reason === 'approver_limit') return { kind: reason };
  return { kind: 'refused' };
}

export function mapConflictToOutcome(
  approvalRequest: ApprovalRequest,
  { actions }: SessionActionsResponse,
  currentCase: Case,
  now: number,
): DecisionOutcome {
  const currentAction = actions.find((action) => action.id === approvalRequest.id);
  const approval = currentAction?.approval ?? null;
  if (approval === null) return { kind: 'not_decidable' };

  if (approval.status === 'approved' || approval.status === 'rejected') {
    return {
      kind: 'already_decided',
      decision: approval.status,
      by: approval.decidedBy?.name ?? null,
    };
  }
  if (hasExpired(approval.status, approval.expiresAt, now)) return { kind: 'expired' };
  if (currentCase.status === 'closed') return { kind: 'closed' };
  return { kind: 'not_decidable' };
}
