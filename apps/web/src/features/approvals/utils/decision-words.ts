import type { ActionId, ApprovalItem } from '@caselens/contracts';

import type { ClosedReason } from '../models/decision-standing';
import { refundRequestOf } from './refund-request';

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
  readonly approving: string;
  /** The title of the approve dialog where no amount can be named. */
  readonly question: string;
}

const KIND_WORDS: Readonly<Record<ActionId, KindWords>> = {
  issueRefund: {
    noun: 'refund',
    approving: 'Approving runs the refund at once.',
    question: 'Refund this order?',
  },
  sendReply: {
    noun: 'reply',
    approving: 'Approving sends the reply at once.',
    question: 'Send this reply to the customer?',
  },
  escalateCase: {
    noun: 'escalation',
    approving: 'Approving escalates the case at once.',
    question: 'Escalate this case?',
  },
  addNote: {
    noun: 'note',
    approving: 'Approving adds the note at once.',
    question: 'Add this note to the case?',
  },
};

export interface DecisionWords {
  readonly approve: string;
  readonly reject: string;
  readonly approving: string;
  readonly approveTitle: string;
  readonly approveText: string;
  readonly rejectTitle: string;
  readonly rejectText: string;
}

const RUNS_AT_ONCE = 'The server runs it as soon as you approve.';

export function decisionWords({ action, caseRef }: ApprovalItem): DecisionWords {
  const { noun, approving, question } = KIND_WORDS[action.actionId];
  const refund = refundRequestOf(action);
  const summary = action.summary ?? `The request of case ${caseRef}`;
  const about = refund === null ? summary : `${refund.amount} on order ${refund.orderId}`;
  return {
    approve: `Approve ${noun}`,
    reject: `Reject ${noun}`,
    approving,
    approveTitle:
      refund === null ? question : `Refund ${refund.amount} on order ${refund.orderId}?`,
    approveText: refund === null ? `${summary}. ${RUNS_AT_ONCE}` : RUNS_AT_ONCE,
    rejectTitle: `Reject this ${noun}?`,
    rejectText: `${about}. Nothing runs, and ${action.requestedBy.name} sees your reason.`,
  };
}
