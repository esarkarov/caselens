import {
  ACTION_ARGS,
  type ActionRecord,
  type ApprovalItem,
  type ListApprovalsResponse,
} from '@caselens/contracts';

import type {
  ApprovalRequest,
  ApprovalsPage,
  MissingApproval,
  RefundRequest,
  StoredApproval,
} from '../models/approval-request';
import type { DecisionOutcome } from '../models/decision';
import { mapActionRecordToOutcome } from './decision-outcome-mapper';

export function mapApprovalsPage(response: ListApprovalsResponse): ApprovalsPage {
  return {
    requests: response.items.map(mapApprovalItemToRequest),
    isComplete: response.nextCursor === null,
  };
}

export function mapApprovalItemToRequest(item: ApprovalItem): ApprovalRequest {
  const { action } = item;
  const { approval } = action;
  const decidedBy = approval?.decidedBy ?? null;
  return {
    id: action.id,
    actionId: action.actionId,
    sessionId: action.sessionId,
    caseId: item.caseId,
    caseReference: item.caseRef,
    summary: action.summary,
    refund: mapRefund(action),
    earlierRefunds: item.earlierRefunds ?? null,
    requestedBy: action.requestedBy,
    requestedAt: action.createdAt,
    isWaiting: action.status === 'pending_approval' && approval?.status === 'pending',
    decidedBy,
    decidedAt: approval?.decidedAt ?? null,
    decisionReason: approval?.reason ?? action.decisionReason,
    isWithdrawn: isDecided(action) && decidedBy?.userId === action.requestedBy.userId,
    outcome: mapStoredOutcome(action),
    ...mapApproval(action),
  };
}

function mapApproval({ approval }: ActionRecord): StoredApproval | MissingApproval {
  if (approval === null) {
    return { approvalId: null, approvalStatus: null, requiredRole: null, expiresAt: null };
  }
  return {
    approvalId: approval.id,
    approvalStatus: approval.status,
    requiredRole: approval.requiredRole,
    expiresAt: approval.expiresAt,
  };
}

function mapRefund(action: ActionRecord): RefundRequest | null {
  if (action.actionId !== 'issueRefund') return null;
  const parsedArguments = ACTION_ARGS.issueRefund.safeParse(action.args);
  return parsedArguments.success ? parsedArguments.data : null;
}

function isDecided({ approval }: ActionRecord): boolean {
  return approval !== null && approval.status !== 'pending';
}

function mapStoredOutcome(action: ActionRecord): DecisionOutcome | null {
  if (!isDecided(action)) return null;
  if (action.status === 'pending_approval') return { kind: 'executing' };
  return mapActionRecordToOutcome(action);
}
