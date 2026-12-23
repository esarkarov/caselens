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

  it('shows nothing of a sign-in but its row', () => {
    expect(
      readableDetails('auth.signed_in', {
        email: 'someone@example.com',
        userAgent: 'agent',
        ip: '203.0.113.1',
      }),
    ).toEqual({});
  });

  it('shows a refused role change by its reason and roles only', () => {
    expect(
      readableDetails('member.role_change_refused', {
        reason: 'not_admin',
        to: 'manager',
        memberId: 'mem_requested',
        email: 'someone@example.com',
      }),
    ).toEqual({ reason: 'not_admin', to: 'manager' });
    expect(
      readableDetails('member.role_change_refused', {
        reason: 'last_admin',
        from: 'admin',
        to: 'tier1',
      }),
    ).toEqual({ reason: 'last_admin', from: 'admin', to: 'tier1' });
    expect(
      readableDetails('member.role_change_refused', { reason: 'The admin said so.', to: 'tier1' }),
    ).toEqual({});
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
