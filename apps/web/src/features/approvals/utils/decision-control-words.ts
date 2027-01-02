import type { ActionId, ApprovalItem } from '@caselens/contracts';

import { formatMinor } from '@/shared/utils/money';

import type { ClosedReason } from '../models/decision-standing';
import { parseRefundRequest } from './refund-request';

const CLOSED_REASON_WORDS: Readonly<Record<ClosedReason, string>> = {
  no_approval: 'This request has no approval to decide.',
  already_answered: 'The server already answered for this request.',
  expired: 'Expired. It can no longer be decided.',
  already_decided: 'Already decided.',
};

export const describeClosedReason = (reason: ClosedReason): string => CLOSED_REASON_WORDS[reason];

interface KindWords {
  readonly noun: string;
  /** What approving does, since nothing asks again after it. */
  readonly approveEffect: string;
  /** The title of the approve dialog where no amount can be named. */
  readonly question: string;
}

const KIND_WORDS: Readonly<Record<ActionId, KindWords>> = {
  issueRefund: {
    noun: 'refund',
    approveEffect: 'Approving runs the refund at once.',
    question: 'Refund this order?',
  },
  sendReply: {
    noun: 'reply',
    approveEffect: 'Approving sends the reply at once.',
    question: 'Send this reply to the customer?',
  },
  escalateCase: {
    noun: 'escalation',
    approveEffect: 'Approving escalates the case at once.',
    question: 'Escalate this case?',
  },
  addNote: {
    noun: 'note',
    approveEffect: 'Approving adds the note at once.',
    question: 'Add this note to the case?',
  },
};

interface DecisionControlWords {
  readonly approveLabel: string;
  readonly rejectLabel: string;
  readonly approveEffect: string;
  readonly approveTitle: string;
  readonly approveText: string;
  readonly rejectTitle: string;
  readonly rejectText: string;
}

const RUNS_AT_ONCE = 'The server runs it as soon as you approve.';

/** The labels and sentences of the buttons and of both dialogs. */
export function describeDecisionControls({ action, caseRef }: ApprovalItem): DecisionControlWords {
  const { noun, approveEffect, question } = KIND_WORDS[action.actionId];
  const refund = parseRefundRequest(action);
  const summary = action.summary ?? `The request of case ${caseRef}`;
  const amountOnOrder =
    refund === null
      ? null
      : `${formatMinor(refund.amountMinor, refund.currency)} on order ${refund.orderId}`;
  return {
    approveLabel: `Approve ${noun}`,
    rejectLabel: `Reject ${noun}`,
    approveEffect,
    approveTitle: amountOnOrder === null ? question : `Refund ${amountOnOrder}?`,
    approveText: amountOnOrder === null ? `${summary}. ${RUNS_AT_ONCE}` : RUNS_AT_ONCE,
    rejectTitle: `Reject this ${noun}?`,
    rejectText: `${amountOnOrder ?? summary}. Nothing runs, and ${action.requestedBy.name} sees your reason.`,
  };
}
