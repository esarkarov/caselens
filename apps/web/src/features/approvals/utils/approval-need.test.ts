import { newId, type PolicyVersionSummary } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { approverWords, describeApprovalNeed, describeEarlierRefunds } from './approval-need';

const policy: PolicyVersionSummary = {
  id: newId('policyVersion'),
  version: 3,
  status: 'active',
  limits: {
    refundApprovalLimitMinor: { tier1: 5000, tier2: 50_000, manager: 500_000, admin: 0 },
  },
  createdAt: '2026-12-01T00:00:00.000Z',
};

const note = { actionId: 'addNote', args: { body: 'Called the customer' } } as const;
const unreadableRefund = { args: { orderId: 'ORD-91C0D4' } };

describe('approverWords', () => {
  it.each([
    ['tier1', 'a tier 1 agent'],
    ['tier2', 'a tier 2 agent or a manager'],
    ['manager', 'a manager'],
  ] as const)('names who can approve what needs %s', (requiredRole, words) => {
    expect(approverWords(requiredRole)).toBe(words);
  });
});

describe('describeApprovalNeed', () => {
  it.each([
    [
      'tier2',
      'A tier 1 agent can refund up to 50.00 USD per order in total. This request needs a tier 2 agent, whose limit is 500.00 USD.',
    ],
    [
      'manager',
      'A tier 2 agent can refund up to 500.00 USD per order in total. This request needs a manager, whose limit is 5000.00 USD.',
    ],
  ] as const)('gives both limits for a refund that needs %s', (requiredRole, words) => {
    const request = createApprovalRequest({ approval: { requiredRole } });
    expect(describeApprovalNeed(request, policy)).toBe(words);
  });

  it.each([
    ['the policy is not known', {}, null],
    ['the action is no refund', { action: note }, policy],
    ['the refund can not be read', { action: unreadableRefund }, policy],
  ] as const)('names only the needed role when %s', (_, changes, known) => {
    expect(describeApprovalNeed(createApprovalRequest(changes), known)).toBe(
      'Needs approval by a tier 2 agent.',
    );
  });

  it('names only the needed role when no role stands below it', () => {
    const request = createApprovalRequest({ approval: { requiredRole: 'tier1' } });
    expect(describeApprovalNeed(request, policy)).toBe('Needs approval by a tier 1 agent.');
  });

  it('says so when the request has no approval', () => {
    const request = createApprovalRequest({ action: { approval: null } });
    expect(describeApprovalNeed(request, policy)).toBe(
      'The server did not say who has to approve it.',
    );
  });
});

describe('describeEarlierRefunds', () => {
  const earlierRefunds = { amountMinor: 600, currency: 'USD' } as const;

  it('gives the earlier sum and the total with this request', () => {
    expect(describeEarlierRefunds(createApprovalRequest({ earlierRefunds }))).toBe(
      '6.00 USD was already refunded or requested on this order. With this request it would be 63.00 USD.',
    );
  });

  it.each([
    ['the server gives no sum', {}],
    ['the sum is zero', { earlierRefunds: { amountMinor: 0, currency: 'USD' } }],
    ['the currency is another', { earlierRefunds: { amountMinor: 600, currency: 'EUR' } }],
    ['the action is no refund', { earlierRefunds, action: note }],
    ['the refund can not be read', { earlierRefunds, action: unreadableRefund }],
  ] as const)('says nothing when %s', (_, changes) => {
    expect(describeEarlierRefunds(createApprovalRequest(changes))).toBeNull();
  });
});
