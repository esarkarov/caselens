import { newId } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { readableDetails } from './details';

describe('readableDetails', () => {
  it('leaves the model, the token counts and the step counts of a run out', () => {
    expect(
      readableDetails('run.ended', {
        status: 'failed',
        errorCode: 'timeout',
        steps: 4,
        toolCalls: 2,
        inputTokens: 900,
        outputTokens: 120,
      }),
    ).toEqual({ status: 'failed', errorCode: 'timeout' });
    expect(readableDetails('run.started', { model: 'some-model', caseId: newId('case') })).toEqual(
      {},
    );
  });

  it('leaves the element id of an action out', () => {
    expect(
      readableDetails('action.requested', { actionId: 'issueRefund', elementId: 'refund-card' }),
    ).toEqual({ actionId: 'issueRefund' });
  });

  it('keeps the terms an approval was asked for under', () => {
    const policy = {
      versionId: newId('policyVersion'),
      refundApprovalLimitMinor: { tier1: 5_000, tier2: 50_000 },
    };
    expect(
      readableDetails('approval.requested', {
        actionId: 'issueRefund',
        elementId: 'refund-card',
        requiredRole: 'tier2',
        committedRefundMinor: 0,
        policy: { ...policy, note: 'internal' },
      }),
    ).toEqual({
      actionId: 'issueRefund',
      requiredRole: 'tier2',
      committedRefundMinor: 0,
      policy,
    });
  });

  it.each([
    ['a type it does not know', 'test.recorded', { note: 'x' }],
    ['a type named like an object member', 'constructor', { name: 'x' }],
    ['a value that is not a code', 'action.not_offered', { reason: 'The customer said so.' }],
    ['a value of the wrong type', 'action.executed', { actionId: 7 }],
    ['a row without its fields', 'approval.refused', {}],
  ])('shows nothing for %s', (_name, type, details) => {
    expect(readableDetails(type, details)).toEqual({});
  });
});
