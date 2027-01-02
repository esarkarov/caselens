import type { ApprovalStatus } from '@caselens/contracts';

import { QUEUE_TABS, WAITING_TAB } from '../constants/queue-tabs';
import type { ApprovalRequest, ApprovalsPage } from '../models/approval-request';
import type { DecisionKind, SignedInPerson } from '../models/decision';
import type { DecisionInFlight, QueueRow, QueueTab, UnconfirmedDecision } from '../models/queue';
import { getDecisionStanding } from './decision';

export function isAccessRefused(error: unknown): boolean {
  return hasStatus(error, 401) || hasStatus(error, 403);
}

export function isRoleRefused(error: unknown): boolean {
  return hasStatus(error, 403);
}

function hasStatus(error: unknown, status: number): boolean {
  return error instanceof Error && 'status' in error && error.status === status;
}

export function findTab(addressStatus: string | null): QueueTab {
  return QUEUE_TABS.find(({ status }) => status === addressStatus) ?? WAITING_TAB;
}

export function getTabAddress(status: ApprovalStatus): string {
  return status === WAITING_TAB.status ? '/approvals' : `/approvals?status=${status}`;
}

export function orderRequests(
  status: ApprovalStatus,
  { requests, isComplete }: ApprovalsPage,
): readonly ApprovalRequest[] {
  if (status !== 'pending' || !isComplete) return requests;
  return requests.toSorted((first, second) => getExpiryTime(first) - getExpiryTime(second));
}

function getExpiryTime({ approval }: ApprovalRequest): number {
  return approval === null ? 0 : Date.parse(approval.expiresAt);
}

export function createQueueRows(
  status: ApprovalStatus,
  approvalsPage: ApprovalsPage,
  person: SignedInPerson,
  answeredRequestIds: ReadonlySet<string>,
  now: number,
): readonly QueueRow[] {
  return orderRequests(status, approvalsPage).map((approvalRequest) => ({
    approvalRequest,
    standing: getDecisionStanding(approvalRequest, person, answeredRequestIds, now),
  }));
}

export function findKindInFlight(
  approvalRequest: ApprovalRequest,
  decisionInFlight: DecisionInFlight | null,
): DecisionKind | null {
  return decisionInFlight?.requestId === approvalRequest.id ? decisionInFlight.kind : null;
}

export function hasLeftQueue(
  unconfirmedDecision: UnconfirmedDecision | null,
  status: ApprovalStatus,
  approvalsPage: ApprovalsPage | undefined,
): boolean {
  if (unconfirmedDecision === null || approvalsPage === undefined) return false;
  if (status !== 'pending' || !approvalsPage.isComplete) return false;
  return !approvalsPage.requests.some(({ id }) => id === unconfirmedDecision.approvalRequest.id);
}

export function countUndecided(rows: readonly QueueRow[]): number {
  return rows.filter(({ standing }) => standing.kind !== 'closed').length;
}

export function describeRequestCount(
  status: ApprovalStatus,
  rows: readonly QueueRow[],
  isComplete: boolean,
): string {
  if (status === 'pending') return describeWaitingRequests(countUndecided(rows), isComplete);
  return describePastRequests(rows.length, isComplete);
}

export function describeWaitingRequests(count: number, isComplete: boolean): string {
  const waiting = describeWaitingCount(count);
  if (isComplete) return waiting;
  return `${waiting} Only the oldest are listed; the next ones follow as these are decided.`;
}

function describeWaitingCount(count: number): string {
  if (count === 0) return 'No request is waiting for a decision.';
  if (count === 1) return '1 request is waiting for a decision.';
  return `${String(count)} requests are waiting for a decision.`;
}

export function describePastRequests(count: number, isComplete: boolean): string {
  const listed = count === 1 ? '1 request.' : `${String(count)} requests, the oldest first.`;
  return isComplete ? listed : `${listed} Only the oldest are listed.`;
}

type WaitingRequestsReading = Readonly<{
  data: ApprovalsPage | undefined;
  isError: boolean;
}>;

export function getWaitingCountLabel(
  { data, isError }: WaitingRequestsReading,
  userId: string | undefined,
): string | null {
  if (isError || data === undefined || userId === undefined) return null;

  const requestsOfOthers = data.requests.filter(({ requestedBy }) => requestedBy.userId !== userId);
  const count = requestsOfOthers.length;
  if (count === 0) return null;
  return data.isComplete ? String(count) : `${String(count)}+`;
}
