import type { ApprovalStatus, DenialReason } from '@caselens/contracts';

import { DENIAL_WORDS } from '@/shared/constants/action-words';
import {
  RESULT_NOT_KNOWN,
  SERVER_ERROR_NOT_KNOWN,
  UNEXPECTED_NOT_KNOWN,
} from '@/shared/constants/result-not-known';
import type { NoticeTone } from '@/shared/models/tone';
import { formatMinor } from '@/shared/utils/money';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import { ACTION_WORDS, OUTCOME_WORDS } from '../constants/decision-words';
import type { ApprovalRequest, RefundRequest } from '../models/approval-request';
import type {
  DecisionOutcome,
  DecisionStanding,
  SignedInPerson,
  UnknownOutcomeKind,
} from '../models/decision';
import type { DecisionInFlight, DecisionNotice } from '../models/queue';
import { canApprove } from './approval-policy';

const UNKNOWN_OUTCOME_WORDS: Readonly<Record<UnknownOutcomeKind, string>> = {
  result_not_known: RESULT_NOT_KNOWN,
  server_error: SERVER_ERROR_NOT_KNOWN,
  unexpected: UNEXPECTED_NOT_KNOWN,
  unreached:
    'No answer from the server, so nothing is shown as done. Your decision may have arrived: check whether the request is still listed before you try again.',
};

const FINAL_OUTCOMES: ReadonlySet<DecisionOutcome['kind']> = new Set([
  'executed',
  'executing',
  'failed',
  'rejected',
  'denied',
  'gone',
  'already_decided',
  'expired',
  'closed',
  'not_decidable',
]);

const INFORMATION_OUTCOMES: ReadonlySet<DecisionOutcome['kind']> = new Set([
  'executing',
  'rejected',
  'already_decided',
]);

export function hasExpired(status: ApprovalStatus, expiresAt: string, now: number): boolean {
  return status === 'expired' || Date.parse(expiresAt) <= now;
}

export function getDecisionStanding(
  approvalRequest: ApprovalRequest,
  person: SignedInPerson,
  answeredRequestIds: ReadonlySet<string>,
  now: number,
): DecisionStanding {
  if (approvalRequest.approvalId === null) return { kind: 'closed', reason: 'no_approval' };

  const { id, approvalStatus, expiresAt, requiredRole, requestedBy, isWaiting } = approvalRequest;
  if (answeredRequestIds.has(id)) return { kind: 'closed', reason: 'already_answered' };
  if (hasExpired(approvalStatus, expiresAt, now)) return { kind: 'closed', reason: 'expired' };
  if (!isWaiting) return { kind: 'closed', reason: 'already_decided' };

  if (requestedBy.userId === person.userId) return { kind: 'own', requiredRole };
  if (!canApprove(person.role, requiredRole)) return { kind: 'reject_only', requiredRole };
  return { kind: 'open' };
}

export function isOutcomeUnknown(
  outcome: DecisionOutcome,
): outcome is Readonly<{ kind: UnknownOutcomeKind }> {
  return outcome.kind in UNKNOWN_OUTCOME_WORDS;
}

export function isOutcomeFinal(outcome: DecisionOutcome): boolean {
  return FINAL_OUTCOMES.has(outcome.kind);
}

export function getOutcomeTone(outcome: DecisionOutcome): NoticeTone {
  if (outcome.kind === 'sending') return 'sending';
  if (outcome.kind === 'executed') return 'success';
  if (isOutcomeUnknown(outcome)) return 'warning';
  if (INFORMATION_OUTCOMES.has(outcome.kind)) return 'progress';
  return 'problem';
}

type DecisionControlWords = Readonly<{
  approveLabel: string;
  rejectLabel: string;
  approveEffect: string;
  approveTitle: string;
  approveText: string;
  rejectTitle: string;
  rejectText: string;
}>;

export function describeDecisionControls(approvalRequest: ApprovalRequest): DecisionControlWords {
  const { actionId, refund, requestedBy } = approvalRequest;
  const { noun, approveEffect, approveQuestion } = ACTION_WORDS[actionId];
  const summary = approvalRequest.summary ?? `The request of case ${approvalRequest.caseReference}`;
  const runsAtOnce = 'The server runs it as soon as you approve.';
  const rejectEffect = `Nothing runs, and ${requestedBy.name} sees your reason.`;
  const commonWords = {
    approveLabel: `Approve ${noun}`,
    rejectLabel: `Reject ${noun}`,
    approveEffect,
    rejectTitle: `Reject this ${noun}?`,
  };

  if (refund === null) {
    return {
      ...commonWords,
      approveTitle: approveQuestion,
      approveText: `${summary}. ${runsAtOnce}`,
      rejectText: `${summary}. ${rejectEffect}`,
    };
  }
  return {
    ...commonWords,
    approveTitle: `Refund ${describeRefund(refund)}?`,
    approveText: runsAtOnce,
    rejectText: `${describeRefund(refund)}. ${rejectEffect}`,
  };
}

function describeRefund({ amountMinor, currency, orderId }: RefundRequest): string {
  return `${formatMinor(amountMinor, currency)} on order ${orderId}`;
}

export function describeOutcome(outcome: DecisionOutcome): string {
  if (isOutcomeUnknown(outcome)) return UNKNOWN_OUTCOME_WORDS[outcome.kind];
  if (outcome.kind === 'denied') return describeDenial(outcome.reason);
  if (outcome.kind === 'already_decided') {
    const earlierDecision =
      outcome.by === null
        ? `this request was ${outcome.decision}`
        : `${outcome.by} ${outcome.decision} this request`;
    return `Already decided: ${earlierDecision}. Your decision changed nothing.`;
  }
  if (outcome.kind === 'rate_limited') {
    return `Not done: too many decisions in a short time, so the server did nothing. Try again ${outcome.wait}.`;
  }
  return OUTCOME_WORDS[outcome.kind];
}

function describeDenial(reason: DenialReason | null): string {
  if (reason === null) return 'Not done: the server denied this action.';
  return `Not done: the server denied this action because ${DENIAL_WORDS[reason]}.`;
}

export function describeResult(outcome: DecisionOutcome): string {
  if (outcome.kind === 'expired') return 'Expired. Nobody decided it in time, and nothing ran.';
  return describeOutcome(outcome);
}

export function describeTypedReason(outcome: DecisionOutcome): string | null {
  if (outcome.kind === 'sending' || outcome.kind === 'rejected') return null;
  if (isOutcomeUnknown(outcome)) {
    return 'It is not known whether your reason was saved. You can copy it.';
  }
  return 'The reason you typed was not saved. You can copy it.';
}

type DecisionMessage = Readonly<{
  id: number;
  tone: NoticeTone;
  text: string;
  roomFor: string | undefined;
}>;

export function createDecisionMessage(
  { id, outcome, approvalRequest }: DecisionNotice,
  decisionInFlight: DecisionInFlight | null,
): DecisionMessage {
  const message = {
    id,
    tone: getOutcomeTone(outcome),
    text: joinSummary(outcome, approvalRequest),
  };
  if (outcome.kind !== 'sending') return { ...message, roomFor: undefined };

  const likelyKind = decisionInFlight?.kind === 'reject' ? 'rejected' : 'executed';
  const likelyText = joinSummary({ kind: likelyKind }, approvalRequest);
  return { ...message, roomFor: titleAndDetail(likelyText).detail };
}

function joinSummary(outcome: DecisionOutcome, { summary }: ApprovalRequest): string {
  const words = describeOutcome(outcome);
  return summary === null ? words : `${words} ${summary}`;
}
