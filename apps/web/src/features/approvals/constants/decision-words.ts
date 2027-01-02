import type { ActionId } from '@caselens/contracts';

import type { ClosedReason, PlainOutcomeKind } from '../models/decision';

export const CLOSED_REASON_WORDS: Readonly<Record<ClosedReason, string>> = {
  no_approval: 'This request has no approval to decide.',
  already_answered: 'The server already answered for this request.',
  expired: 'Expired. It can no longer be decided.',
  already_decided: 'Already decided.',
};

type ActionWords = Readonly<{
  noun: string;
  approveEffect: string;
  approveQuestion: string;
}>;

export const ACTION_WORDS: Readonly<Record<ActionId, ActionWords>> = {
  issueRefund: {
    noun: 'refund',
    approveEffect: 'Approving runs the refund at once.',
    approveQuestion: 'Refund this order?',
  },
  sendReply: {
    noun: 'reply',
    approveEffect: 'Approving sends the reply at once.',
    approveQuestion: 'Send this reply to the customer?',
  },
  escalateCase: {
    noun: 'escalation',
    approveEffect: 'Approving escalates the case at once.',
    approveQuestion: 'Escalate this case?',
  },
  addNote: {
    noun: 'note',
    approveEffect: 'Approving adds the note at once.',
    approveQuestion: 'Add this note to the case?',
  },
};

export const OUTCOME_WORDS: Readonly<Record<PlainOutcomeKind, string>> = {
  sending: 'Sending your decision…',
  executed: 'Approved. The server ran the action.',
  executing: 'In progress. The result is not known yet.',
  failed: 'Approved, but the action failed and changed nothing.',
  rejected: 'Rejected. Nothing ran.',
  self_approval: 'Not done: you made this request, so someone else has to decide it.',
  approver_limit:
    'Not done: with this request, the refunds on the order are above your approval limit.',
  refused: 'Not done: the server refused your decision.',
  forbidden: 'Not done: your role cannot decide requests.',
  not_verified: 'Not done: this page is out of date. Reload the page, then decide again.',
  signed_out: 'Not done: you are signed out.',
  gone: 'Not done: this request no longer exists, or you can no longer see its case.',
  invalid: 'Not done: the server did not accept this decision.',
  expired: 'Not done: this request expired before your decision.',
  closed: 'Not done: the case is closed.',
  not_decidable: 'Not done: this request can no longer be decided.',
};
