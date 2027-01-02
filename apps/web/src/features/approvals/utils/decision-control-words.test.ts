import { describe, expect, it } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { describeDecisionControls } from './decision-control-words';

describe('describeDecisionControls', () => {
  it.each([
    ['USD', 5700, 'Refund 57.00 USD on order ORD-91C0D4', '57.00 USD on order ORD-91C0D4'],
    ['EUR', 41_050, 'Refund 410.50 EUR on order ORD-91C0D4', '410.50 EUR on order ORD-91C0D4'],
  ] as const)('names the amount and the order of a refund in %s', (...given) => {
    const [currency, amountMinor, summary, about] = given;
    const args = { orderId: 'ORD-91C0D4', amountMinor, currency };

    expect(describeDecisionControls(createApprovalRequest({ action: { args, summary } }))).toEqual({
      approveLabel: 'Approve refund',
      rejectLabel: 'Reject refund',
      approveEffect: 'Approving runs the refund at once.',
      approveTitle: `Refund ${about}?`,
      approveText: 'The server runs it as soon as you approve.',
      rejectTitle: 'Reject this refund?',
      rejectText: `${about}. Nothing runs, and Avery Tier1 sees your reason.`,
    });
  });

  it.each([
    [
      'sendReply',
      { body: 'Hello' },
      'reply',
      'Approving sends the reply at once.',
      'Send this reply to the customer?',
    ],
    [
      'escalateCase',
      { reason: 'Fraud' },
      'escalation',
      'Approving escalates the case at once.',
      'Escalate this case?',
    ],
    [
      'addNote',
      { body: 'Called' },
      'note',
      'Approving adds the note at once.',
      'Add this note to the case?',
    ],
  ] as const)('uses the summary of the server for %s', (actionId, args, noun, effect, title) => {
    const summary = 'What the server wrote';

    expect(
      describeDecisionControls(createApprovalRequest({ action: { actionId, args, summary } })),
    ).toEqual({
      approveLabel: `Approve ${noun}`,
      rejectLabel: `Reject ${noun}`,
      approveEffect: effect,
      approveTitle: title,
      approveText: 'What the server wrote. The server runs it as soon as you approve.',
      rejectTitle: `Reject this ${noun}?`,
      rejectText: 'What the server wrote. Nothing runs, and Avery Tier1 sees your reason.',
    });
  });

  it('names the case when a refund can not be read and has no summary', () => {
    const request = createApprovalRequest({ action: { args: {}, summary: null } });

    expect(describeDecisionControls(request)).toMatchObject({
      approveTitle: 'Refund this order?',
      approveText: 'The request of case HG-1002. The server runs it as soon as you approve.',
      rejectText: 'The request of case HG-1002. Nothing runs, and Avery Tier1 sees your reason.',
    });
  });
});
