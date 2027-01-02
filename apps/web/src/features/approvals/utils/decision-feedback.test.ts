import { describe, expect, it } from 'vitest';

import type { DecisionNotice } from '../models/decision-notice';
import { createApprovalRequest } from '../testing/approval-request';
import { createDecisionFeedback } from './decision-feedback';

const SUMMARY = 'Refund 57.00 USD on order ORD-91C0D4';

const noticeWith = (changes: Partial<DecisionNotice>): DecisionNotice => ({
  id: 4,
  outcome: { kind: 'sending' },
  approvalRequest: createApprovalRequest({ action: { summary: SUMMARY } }),
  typedReason: null,
  ...changes,
});

describe('createDecisionFeedback', () => {
  it.each([
    ['approve', `The server ran the action. ${SUMMARY}`],
    ['reject', `Nothing ran. ${SUMMARY}`],
  ] as const)('keeps room for the likely answer while it sends: %s', (decision, roomFor) => {
    expect(createDecisionFeedback(noticeWith({}), { approvalId: 'a', decision })).toEqual({
      id: 4,
      tone: 'sending',
      text: `Sending your decision… ${SUMMARY}`,
      roomFor,
    });
  });

  it.each([
    [{ kind: 'executed' }, 'success', 'Approved. The server ran the action.'],
    [{ kind: 'expired' }, 'problem', 'Not done: this request expired before your decision.'],
    [
      { kind: 'server_error' },
      'warning',
      'The server had an error, so the result is not known. Check the case before you try again.',
    ],
  ] as const)('names the request after the answer %o and keeps no room', (outcome, tone, words) => {
    const inFlight = { approvalId: 'a', decision: 'approve' } as const;

    expect(createDecisionFeedback(noticeWith({ outcome }), inFlight)).toEqual({
      id: 4,
      tone,
      text: `${words} ${SUMMARY}`,
      roomFor: undefined,
    });
  });

  it('gives only the outcome when the server could not describe the request', () => {
    const notice = noticeWith({
      outcome: { kind: 'rejected' },
      approvalRequest: createApprovalRequest({ action: { summary: null } }),
    });

    expect(createDecisionFeedback(notice, null).text).toBe('Rejected. Nothing ran.');
  });
});
