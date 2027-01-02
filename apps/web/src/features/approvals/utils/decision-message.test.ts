import { describe, expect, it } from 'vitest';

import type { DecisionNotice } from '../models/decision-notice';
import { createApprovalRequest } from '../testing/approval-request';
import { createDecisionMessage, toneOfDecision } from './decision-message';

const SUMMARY = 'Refund 57.00 USD on order ORD-91C0D4';

const noticeWith = (changes: Partial<DecisionNotice>): DecisionNotice => ({
  id: 4,
  outcome: { kind: 'sending' },
  approvalRequest: createApprovalRequest({ action: { summary: SUMMARY } }),
  typedReason: null,
  ...changes,
});

describe('the kind of message for a decision', () => {
  it.each(['result_not_known', 'server_error', 'unexpected', 'unreached'] as const)(
    'is a warning for %s: nobody knows whether it succeeded or failed',
    (kind) => {
      expect(toneOfDecision({ kind })).toBe('warning');
    },
  );

  it.each(['failed', 'refused', 'forbidden', 'expired', 'closed', 'gone'] as const)(
    'is an error for %s, which the server answered',
    (kind) => {
      expect(toneOfDecision({ kind })).toBe('problem');
    },
  );

  it('is a success only for an action that ran', () => {
    expect(toneOfDecision({ kind: 'executed' })).toBe('success');
    expect(toneOfDecision({ kind: 'executing' })).toBe('progress');
    expect(toneOfDecision({ kind: 'sending' })).toBe('sending');
    expect(toneOfDecision({ kind: 'rejected' })).toBe('progress');
  });
});

describe('createDecisionMessage', () => {
  it.each([
    ['approve', `The server ran the action. ${SUMMARY}`],
    ['reject', `Nothing ran. ${SUMMARY}`],
  ] as const)('keeps room for the likely answer while it sends: %s', (decision, roomFor) => {
    expect(createDecisionMessage(noticeWith({}), { approvalId: 'a', decision })).toEqual({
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

    expect(createDecisionMessage(noticeWith({ outcome }), inFlight)).toEqual({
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

    expect(createDecisionMessage(notice, null).text).toBe('Rejected. Nothing ran.');
  });
});
