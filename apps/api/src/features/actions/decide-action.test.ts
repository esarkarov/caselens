import type { RoleLimits } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import {
  canDecideApproval,
  decideAction,
  isApproverRole,
  type DecisionInput,
} from './decide-action';
import type { StoredOffer } from './registry';

const limits: RoleLimits = { tier1: 5_000, tier2: 50_000, manager: 500_000, admin: 0 };
const hg1002 = { orderRef: 'ORD-91C0D4', totalMinor: 5_700, currency: 'USD' } as const;

const refund = (amountMinor: number, orderId = 'ORD-91C0D4'): StoredOffer => ({
  component: 'ApprovalCard',
  channel: null,
  actionId: 'issueRefund',
  args: { orderId, amountMinor, currency: 'USD' },
});

const input = (change: Partial<DecisionInput>): DecisionInput => ({
  caseStatus: 'open',
  role: 'tier1',
  offer: refund(5_000),
  order: hg1002,
  committedRefundMinor: 0,
  limits,
  ...change,
});

describe('decideAction', () => {
  it('executes a refund within the role limit and the order total', () => {
    expect(decideAction(input({}))).toEqual({
      outcome: 'execute',
      action: {
        actionId: 'issueRefund',
        args: { orderId: 'ORD-91C0D4', amountMinor: 5_000, currency: 'USD' },
        summary: 'Refund 50.00 USD on order ORD-91C0D4',
      },
    });
  });

  it('does not refund the whole of HG-1002 in two parts without approval', () => {
    expect(decideAction(input({ offer: refund(5_000) })).outcome).toBe('execute');

    expect(decideAction(input({ offer: refund(700), committedRefundMinor: 5_000 }))).toMatchObject({
      outcome: 'pending_approval',
      requiredRole: 'tier2',
    });
    expect(decideAction(input({ offer: refund(700), committedRefundMinor: 5_700 }))).toMatchObject({
      outcome: 'denied',
      reason: 'exceeds_refundable',
    });
  });

  it('asks the lowest role whose limit covers the cumulative amount', () => {
    const order = { ...hg1002, totalMinor: 1_000_000 };
    expect(decideAction(input({ order, offer: refund(5_001) }))).toMatchObject({
      outcome: 'pending_approval',
      requiredRole: 'tier2',
    });
    expect(
      decideAction(input({ order, role: 'tier2', offer: refund(1), committedRefundMinor: 50_000 })),
    ).toMatchObject({ outcome: 'pending_approval', requiredRole: 'manager' });
    expect(decideAction(input({ order, role: 'manager', offer: refund(500_000) })).outcome).toBe(
      'execute',
    );
  });

  it('denies a refund above every limit', () => {
    const order = { ...hg1002, totalMinor: 1_000_000 };
    expect(decideAction(input({ order, role: 'manager', offer: refund(500_001) }))).toMatchObject({
      outcome: 'denied',
      reason: 'exceeds_every_limit',
      action: { summary: 'Refund 5000.01 USD on order ORD-91C0D4' },
    });
  });

  it('denies every refund when no policy grants a limit', () => {
    const none = { tier1: 0, tier2: 0, manager: 0, admin: 0 };
    expect(decideAction(input({ limits: none, offer: refund(1) }))).toMatchObject({
      outcome: 'denied',
      reason: 'exceeds_every_limit',
    });
  });

  it('denies a refund over the order total before looking at limits', () => {
    expect(decideAction(input({ role: 'manager', offer: refund(5_701) }))).toEqual({
      outcome: 'denied',
      reason: 'exceeds_refundable',
      action: null,
    });
  });

  it('denies forged arguments, another order and another currency without an action', () => {
    expect(decideAction(input({ offer: { ...refund(100), args: { amountMinor: 100 } } }))).toEqual({
      outcome: 'denied',
      reason: 'invalid_arguments',
      action: null,
    });
    expect(decideAction(input({ offer: refund(100, 'ORD-8F3A21') }))).toMatchObject({
      outcome: 'denied',
      reason: 'unknown_target',
    });
    expect(
      decideAction(
        input({ offer: { ...refund(100), args: { ...refund(100).args, currency: 'GBP' } } }),
      ),
    ).toMatchObject({ outcome: 'denied', reason: 'currency_mismatch' });
  });

  it('denies a reply offered from a note editor', () => {
    const offer: StoredOffer = {
      component: 'DraftEditor',
      channel: 'note',
      actionId: 'sendReply',
      args: { body: 'Hello' },
    };
    expect(decideAction(input({ offer }))).toEqual({
      outcome: 'denied',
      reason: 'unsupported_offer',
      action: null,
    });
  });

  it('executes a note, a reply and an escalation without a monetary limit', () => {
    const offers: StoredOffer[] = [
      { component: 'DraftEditor', channel: 'note', actionId: 'addNote', args: { body: 'Seen' } },
      { component: 'DraftEditor', channel: 'chat', actionId: 'sendReply', args: { body: 'Hi' } },
      { component: 'ApprovalCard', channel: null, actionId: 'escalateCase', args: { reason: 'x' } },
    ];
    for (const offer of offers) {
      expect(
        decideAction(input({ offer, order: null, limits: { ...limits, tier1: 0 } })).outcome,
      ).toBe('execute');
    }
  });

  it('blocks a closed case before reading the offer, and only a closed one', () => {
    const forged = { ...refund(100), args: { anything: true } };
    expect(decideAction(input({ caseStatus: 'closed', offer: forged }))).toEqual({
      outcome: 'blocked',
      reason: 'case_closed',
    });
    expect(decideAction(input({ caseStatus: 'resolved' })).outcome).toBe('execute');
  });
});

describe('canDecideApproval', () => {
  it.each([
    ['tier2', 50_000, true],
    ['tier2', 50_001, false],
    ['manager', 500_000, true],
    ['manager', 500_001, false],
  ] as const)('lets %s decide a total of %i: %s', (role, total, allowed) => {
    expect(canDecideApproval(role, limits, total)).toBe(allowed);
  });

  it.each(['tier1', 'admin'] as const)('never lets %s decide, whatever the amount', (role) => {
    expect(canDecideApproval(role, { ...limits, [role]: 1_000_000 }, 1)).toBe(false);
    expect(isApproverRole(role)).toBe(false);
  });
});
