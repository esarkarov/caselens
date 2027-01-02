import { describe, expect, it } from 'vitest';

import { createApprovalItem, createApprovalRequest } from '../testing/approval-request';
import { mapApprovalItemToRequest, mapApprovalsPage } from './approval-request-mapper';

const requester = { userId: globalThis.crypto.randomUUID(), name: 'Avery Tier1' };
const approver = { userId: globalThis.crypto.randomUUID(), name: 'Casey Manager' };

describe('mapApprovalItemToRequest', () => {
  it('gives a waiting refund its own flat shape', () => {
    const item = createApprovalItem({
      earlierRefunds: { amountMinor: 600, currency: 'USD' },
      action: { requestedBy: requester },
    });
    const { action, caseId } = item;

    expect(mapApprovalItemToRequest(item)).toEqual({
      id: action.id,
      actionId: 'issueRefund',
      sessionId: action.sessionId,
      caseId,
      caseReference: 'HG-1002',
      summary: 'Refund 57.00 USD on order ORD-91C0D4',
      refund: { orderId: 'ORD-91C0D4', amountMinor: 5700, currency: 'USD' },
      earlierRefunds: { amountMinor: 600, currency: 'USD' },
      requestedBy: requester,
      requestedAt: '2026-12-14T09:30:00.000Z',
      isWaiting: true,
      decidedBy: null,
      decidedAt: null,
      decisionReason: null,
      isWithdrawn: false,
      outcome: null,
      approvalId: action.approval?.id,
      approvalStatus: 'pending',
      requiredRole: 'tier2',
      expiresAt: '2026-12-15T09:30:00.000Z',
    });
  });

  it('gives a request without an approval no value of one', () => {
    expect(createApprovalRequest({ action: { approval: null } })).toMatchObject({
      approvalId: null,
      approvalStatus: null,
      requiredRole: null,
      expiresAt: null,
      isWaiting: false,
      outcome: null,
    });
  });

  describe('the refund', () => {
    const refund = { orderId: 'ORD-77AA10', amountMinor: 41_050, currency: 'EUR' };

    it('has the order, the amount in minor units and the currency', () => {
      expect(createApprovalRequest({ action: { args: refund } }).refund).toEqual(refund);
    });

    it('is null for another kind of action, whatever its values', () => {
      const request = createApprovalRequest({ action: { actionId: 'addNote', args: refund } });
      expect(request.refund).toBeNull();
    });

    it.each([
      ['nothing is stored', {}],
      ['the amount is a text', { ...refund, amountMinor: '41050' }],
      ['the amount is no whole number', { ...refund, amountMinor: 410.5 }],
      ['the currency is not known', { ...refund, currency: 'JPY' }],
      ['there is a value it does not know', { ...refund, note: 'x' }],
    ])('is null when %s', (_, args) => {
      expect(createApprovalRequest({ action: { args } }).refund).toBeNull();
    });
  });

  describe('the outcome', () => {
    it.each(['approved', 'rejected', 'expired'] as const)('is there once it is %s', (status) => {
      const request = createApprovalRequest({ approval: { status } });
      expect(request.outcome).not.toBeNull();
      expect(request.approvalStatus).toBe(status);
    });

    it.each([
      ['still waits', {}],
      ['has no approval', { action: { approval: null } }],
    ])('is null for a request that %s', (_, changes) => {
      expect(createApprovalRequest(changes).outcome).toBeNull();
    });

    it.each([
      ['pending_approval', { kind: 'executing' }],
      ['executed', { kind: 'executed' }],
      ['expired', { kind: 'expired' }],
      ['denied', { kind: 'denied', reason: null }],
    ] as const)('of a decided request that is stored as %s is %o', (status, outcome) => {
      const request = createApprovalRequest({
        action: { status },
        approval: { status: 'approved' },
      });
      expect(request.outcome).toEqual(outcome);
    });
  });

  describe('a withdrawal', () => {
    it.each([
      ['the requester decided it', { status: 'rejected', decidedBy: requester }, true],
      ['an approver decided it', { status: 'rejected', decidedBy: approver }, false],
      ['nobody is named', { status: 'expired', decidedBy: null }, false],
      ['it still waits', { status: 'pending', decidedBy: null }, false],
    ] as const)('is told by who decided: %s', (_, approval, expected) => {
      const request = createApprovalRequest({ action: { requestedBy: requester }, approval });
      expect(request.isWithdrawn).toBe(expected);
    });

    it('is none without an approval', () => {
      const request = createApprovalRequest({
        action: { requestedBy: requester, approval: null },
      });
      expect(request.isWithdrawn).toBe(false);
    });
  });

  describe('the reason that counts', () => {
    it.each([
      ["the approver's", 'No photo', null, 'No photo'],
      ["the requester's", null, 'My mistake', 'My mistake'],
      ["the approver's before the requester's", 'No photo', 'My mistake', 'No photo'],
      ['none', null, null, null],
    ])('is %s', (_, reason, decisionReason, expected) => {
      const request = createApprovalRequest({
        action: { status: 'rejected', decisionReason },
        approval: { status: 'rejected', reason },
      });
      expect(request.decisionReason).toBe(expected);
    });
  });
});

describe('mapApprovalsPage', () => {
  it.each([
    ['the last page', null, true],
    ['a first page with more behind it', 'more', false],
  ])('tells whether the list is complete: %s', (_, nextCursor, isComplete) => {
    const item = createApprovalItem();
    expect(mapApprovalsPage({ items: [item], nextCursor })).toEqual({
      requests: [mapApprovalItemToRequest(item)],
      isComplete,
    });
  });
});
