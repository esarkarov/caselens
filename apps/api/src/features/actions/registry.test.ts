import { ActionRecord, type Element } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import type { CaseOrder } from '../cases';
import { QUOTED_REASON_MAX, readOffer, validateOffer, type StoredOffer } from './registry';

const order: CaseOrder = { orderRef: 'ORD-91C0D4', totalMinor: 5700, currency: 'USD' };
const refundArgs = { orderId: 'ORD-91C0D4', amountMinor: 5000, currency: 'USD' };

const element = (type: string, props: Element['props'], v = 1): Element => ({
  id: 'offer',
  type,
  v,
  props,
});
const card = (actionId: string, args: Element['props']) =>
  element('ApprovalCard', { title: 'Refund', rationale: 'Damaged', action: { actionId, args } });
const draft = (channel: string, actionId: string, body = 'Hello') =>
  element('DraftEditor', { title: 'Reply', channel, action: { actionId, args: { body } } });

const offerOf = (value: Element): StoredOffer => {
  const offer = readOffer(value);
  if (offer === null) throw new Error('Expected an offer');
  return offer;
};

describe('readOffer', () => {
  it('reads the action of an approval card and of a draft editor', () => {
    expect(readOffer(card('issueRefund', refundArgs))).toEqual({
      component: 'ApprovalCard',
      channel: null,
      actionId: 'issueRefund',
      args: refundArgs,
    });
    expect(readOffer(draft('chat', 'sendReply'))).toEqual({
      component: 'DraftEditor',
      channel: 'chat',
      actionId: 'sendReply',
      args: { body: 'Hello' },
    });
  });

  it.each([
    ['a component without actions', element('Text', { text: 'Refund 57.00' })],
    ['another component version', element('ApprovalCard', card('addNote', {}).props, 2)],
    ['props that break the component', element('ApprovalCard', { action: { actionId: 'x' } })],
    ['an action outside the registry', card('deleteCustomer', {})],
  ])('finds no offer in %s', (_label, value) => {
    expect(readOffer(value)).toBeNull();
  });
});

describe('validateOffer', () => {
  it('computes the summary from the validated arguments', () => {
    expect(validateOffer(offerOf(card('issueRefund', refundArgs)), order)).toEqual({
      ok: true,
      action: {
        actionId: 'issueRefund',
        args: refundArgs,
        summary: 'Refund 50.00 USD on order ORD-91C0D4',
      },
    });
    expect(validateOffer(offerOf(draft('email', 'sendReply')), null)).toMatchObject({
      ok: true,
      action: { summary: 'Send this reply to the customer by email' },
    });
    expect(validateOffer(offerOf(draft('note', 'addNote')), null)).toMatchObject({
      ok: true,
      action: { summary: 'Add this note to the case' },
    });
  });

  it.each([
    ['a reply from a note editor', draft('note', 'sendReply')],
    ['a note from an email editor', draft('email', 'addNote')],
    ['a note from a chat editor', draft('chat', 'addNote')],
    ['a reply from an approval card', card('sendReply', { body: 'Hello' })],
    ['a note from an approval card', card('addNote', { body: 'Hello' })],
  ])('refuses %s as unsupported', (_label, value) => {
    expect(validateOffer(offerOf(value), order)).toEqual({
      ok: false,
      reason: 'unsupported_offer',
    });
  });

  it.each([
    ['an extra key', { ...refundArgs, shipReplacement: true }],
    ['an amount as text', { ...refundArgs, amountMinor: '5000' }],
    ['a negative amount', { ...refundArgs, amountMinor: -100 }],
    ['a missing currency', { orderId: 'ORD-91C0D4', amountMinor: 5000 }],
  ])('refuses forged refund arguments with %s', (_label, args) => {
    expect(validateOffer(offerOf(card('issueRefund', args)), order)).toEqual({
      ok: false,
      reason: 'invalid_arguments',
    });
  });

  it('quotes the escalation reason as the agent’s, unchecked by the server', () => {
    const reason = 'Account access <b>locked</b>\nafter   three failed sign-ins.';
    expect(validateOffer(offerOf(card('escalateCase', { reason })), null)).toEqual({
      ok: true,
      action: {
        actionId: 'escalateCase',
        args: { reason },
        summary:
          'Escalate this case. Reason proposed by the agent, not checked by the server: “Account access <b>locked</b> after three failed sign-ins.”',
      },
    });
  });

  it('bounds the quoted reason so the summary fits its contract', () => {
    const reason = `${'é'.repeat(QUOTED_REASON_MAX)}${'x'.repeat(600 - QUOTED_REASON_MAX)}`;
    const validated = validateOffer(offerOf(card('escalateCase', { reason })), null);
    if (!validated.ok) throw new Error('Expected a valid escalation');
    const { summary } = validated.action;

    expect(summary.endsWith(`${'é'.repeat(QUOTED_REASON_MAX - 1)}…”`)).toBe(true);
    expect(summary).not.toContain('x');
    expect(ActionRecord.shape.summary.safeParse(summary).success).toBe(true);
  });

  it('bounds a reason of characters outside the basic plane without splitting one', () => {
    const reason = '🔒'.repeat(300);
    const validated = validateOffer(offerOf(card('escalateCase', { reason })), null);
    if (!validated.ok) throw new Error('Expected a valid escalation');
    const { summary } = validated.action;

    expect(ActionRecord.shape.summary.safeParse(summary).success).toBe(true);
    expect(summary.endsWith('🔒…”')).toBe(true);
    expect(summary).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
  });

  it('refuses forged escalation arguments', () => {
    expect(
      validateOffer(offerOf(card('escalateCase', { reason: 'x', priority: 'p0' })), order),
    ).toEqual({ ok: false, reason: 'invalid_arguments' });
  });

  it.each([
    ['another order', { ...refundArgs, orderId: 'ORD-8F3A21' }, order, 'unknown_target'],
    ['a case without an order', refundArgs, null, 'unknown_target'],
    ['another currency', { ...refundArgs, currency: 'EUR' }, order, 'currency_mismatch'],
    [
      'more than the order total',
      { ...refundArgs, amountMinor: 5701 },
      order,
      'exceeds_refundable',
    ],
  ])('refuses a refund on %s', (_label, args, target, reason) => {
    expect(validateOffer(offerOf(card('issueRefund', args)), target)).toEqual({
      ok: false,
      reason,
    });
  });
});
