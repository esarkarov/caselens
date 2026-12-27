import { describe, expect, it } from 'vitest';

import {
  ApprovalDecisionRequest,
  ApprovalId,
  ApprovalItem,
  ApprovalParams,
  ApprovalStatus,
  ListApprovalsQuery,
  ListApprovalsResponse,
  newId,
} from './index';

const approval = {
  id: newId('approval'),
  requiredRole: 'tier2',
  status: 'pending',
  expiresAt: '2026-12-11T10:00:00.000Z',
  decidedBy: null,
  decidedAt: null,
  reason: null,
};

const item = {
  caseId: newId('case'),
  caseRef: 'HG-1002',
  action: {
    id: newId('actionRecord'),
    sessionId: newId('session'),
    elementId: 'refund',
    actionId: 'issueRefund',
    args: { orderId: 'ORD-91C0D4', amountMinor: 5700, currency: 'USD' },
    status: 'pending_approval',
    summary: 'Refund 57.00 USD on order ORD-91C0D4',
    requestedBy: { userId: 'user_1', name: 'Tess Tier' },
    createdAt: '2026-12-10T10:00:00.000Z',
    executedAt: null,
    denialReason: null,
    decisionReason: null,
    approval,
  },
};

describe('approval ids and statuses', () => {
  it('use the apr_ prefix and refuse other prefixes', () => {
    expect(approval.id).toMatch(/^apr_[0-9a-f]{32}$/);
    expect(ApprovalId.safeParse(approval.id).success).toBe(true);
    expect(ApprovalId.safeParse(newId('actionRecord')).success).toBe(false);
    expect(ApprovalParams.safeParse({ approvalId: newId('case') }).success).toBe(false);
  });

  it('has the four approval statuses', () => {
    expect(ApprovalStatus.options).toEqual(['pending', 'approved', 'rejected', 'expired']);
  });
});

describe('ListApprovalsQuery', () => {
  it('lists pending approvals by default and coerces the limit', () => {
    expect(ListApprovalsQuery.parse({})).toEqual({ status: 'pending', limit: 25 });
    expect(ListApprovalsQuery.parse({ status: 'expired', limit: '5' })).toEqual({
      status: 'expired',
      limit: 5,
    });
    expect(ListApprovalsQuery.safeParse({ status: 'pending_approval' }).success).toBe(false);
  });
});

describe('ApprovalItem', () => {
  it('pages items that carry the case and the action with its approval', () => {
    expect(ListApprovalsResponse.safeParse({ items: [item], nextCursor: null }).success).toBe(true);
  });

  it('may say what was refunded before on the order: an amount, 0 included, or nothing', () => {
    expect(ApprovalItem.parse(item)).not.toHaveProperty('earlierRefunds');
    for (const amountMinor of [0, 600]) {
      const earlierRefunds = { amountMinor, currency: 'USD' };
      expect(ApprovalItem.parse({ ...item, earlierRefunds })).toMatchObject({ earlierRefunds });
    }
  });

  it.each([
    ['a negative amount', { amountMinor: -1, currency: 'USD' }],
    ['no currency', { amountMinor: 600 }],
    ['another field', { amountMinor: 600, currency: 'USD', orderId: 'ORD-1' }],
    ['null', null],
  ])('refuses earlier refunds with %s', (_label, earlierRefunds) => {
    expect(ApprovalItem.safeParse({ ...item, earlierRefunds }).success).toBe(false);
  });

  it('drops server-only fields', () => {
    const parsed = ApprovalItem.parse({
      ...item,
      organizationId: 'org_1',
      action: { ...item.action, requestHash: 'a'.repeat(64) },
    });
    expect(Object.keys(parsed).sort()).toEqual(['action', 'caseId', 'caseRef']);
    expect(parsed.action).not.toHaveProperty('requestHash');
  });
});

describe('ApprovalDecisionRequest', () => {
  it('approves with or without a reason', () => {
    expect(ApprovalDecisionRequest.safeParse({ decision: 'approve' }).success).toBe(true);
    expect(
      ApprovalDecisionRequest.safeParse({ decision: 'approve', reason: 'Within policy' }).success,
    ).toBe(true);
  });

  it.each([
    ['without a reason', { decision: 'reject' }],
    ['with a blank reason', { decision: 'reject', reason: '   ' }],
    ['with a reason over 500 characters', { decision: 'reject', reason: 'x'.repeat(501) }],
    ['with an unknown decision', { decision: 'escalate', reason: 'x' }],
    ['with an extra key', { decision: 'approve', approverId: 'user_2' }],
  ])('refuses a decision %s', (_label, body) => {
    expect(ApprovalDecisionRequest.safeParse(body).success).toBe(false);
  });
});
