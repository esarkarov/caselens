import {
  newId,
  type ActionOffer,
  type ActionRecord,
  type ActionRef,
  type SessionActionsResponse,
} from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { sessionId } from '../testing/fake-event-source';
import { orderCurrency } from './order-currency';

const refund = (currency: string): ActionRef => ({
  actionId: 'issueRefund',
  args: { orderId: 'HG-1002', amountMinor: 600, currency },
});
const REPLY: ActionRef = { actionId: 'sendReply', args: { body: 'Hello.' } };

const offer = (action: ActionRef, blocked: ActionOffer['blocked'] = null): ActionOffer => ({
  elementId: 'card',
  ...action,
  summary: null,
  requiredRole: null,
  blocked,
});
const record = (action: ActionRef, status: ActionRecord['status']): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'card',
  ...action,
  status,
  summary: null,
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
  createdAt: '2026-12-11T09:00:00.000Z',
  executedAt: null,
  denialReason: null,
  decisionReason: null,
  approval: null,
});
const known = (
  offers: readonly ActionOffer[],
  actions: readonly ActionRecord[] = [],
): SessionActionsResponse => ({ surfaceRev: 1, offers: [...offers], actions: [...actions] });

describe('orderCurrency', () => {
  it('stays known once the refund was requested and its offer is taken', () => {
    const read = known(
      [offer(refund('EUR'), 'already_requested')],
      [record(refund('EUR'), 'executed')],
    );

    expect(orderCurrency(read)).toBe('EUR');
  });

  it('is never taken from a refund that the server denied or would not accept', () => {
    const wrong = refund('USD');

    expect(
      orderCurrency(known([offer(wrong, 'currency_mismatch')], [record(wrong, 'denied')])),
    ).toBeNull();
    expect(
      orderCurrency(
        known(
          [offer(wrong, 'currency_mismatch')],
          [record(wrong, 'denied'), record(refund('EUR'), 'pending_approval')],
        ),
      ),
    ).toBe('EUR');
  });

  it('is found behind another action, and not guessed from one', () => {
    expect(orderCurrency(known([offer(REPLY), offer(refund('EUR'))]))).toBe('EUR');
    expect(orderCurrency(known([offer(REPLY)]))).toBeNull();
  });

  it('is not known from a refund whose values do not fit the contract', () => {
    expect(orderCurrency(known([offer(refund('euros'))]))).toBeNull();
  });
});
