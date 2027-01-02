import type { ActionRecord, Case, SessionActionsResponse } from '@caselens/contracts';

import {
  ApiContractError,
  ApiError,
  deniedReasonOf,
  isRequestNotVerified,
  tooManyRequestsWait,
  unavailableOf,
} from '@/shared/api-client';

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
  if (error instanceof ApiContractError) return { kind: 'server_error' };
  if (!(error instanceof ApiError)) return { kind: 'unreached' };

  const wait = tooManyRequestsWait(error);
  if (wait !== null) return { kind: 'rate_limited', wait };
  if (unavailableOf(error) !== null) return { kind: 'result_not_known' };
  if (error.status >= 500) return { kind: 'server_error' };

  switch (error.status) {
    case 400:
      return { kind: 'invalid' };
    case 401:
      return { kind: 'signed_out' };
    case 403:
      return mapForbiddenError(error);
    case 404:
      return { kind: 'gone' };
    case 409:
      return 'conflict';
    default:
      return { kind: 'unreached' };
  }
}

function mapForbiddenError(error: ApiError): DecisionOutcome {
  if (isRequestNotVerified(error)) return { kind: 'not_verified' };
  if (error.code !== 'action_denied') return { kind: 'forbidden' };

  const reason = deniedReasonOf(error.body);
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
