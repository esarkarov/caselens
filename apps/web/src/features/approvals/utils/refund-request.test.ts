import { describe, expect, it } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { parseRefundRequest } from './refund-request';

const refund = { orderId: 'ORD-77AA10', amountMinor: 41_050, currency: 'EUR' };

describe('parseRefundRequest', () => {
  it('reads the order, the amount in minor units and the currency', () => {
    const { action } = createApprovalRequest({ action: { args: refund } });
    expect(parseRefundRequest(action)).toMatchObject(refund);
  });

  it('reads no refund from another kind of action, whatever its values', () => {
    const { action } = createApprovalRequest({ action: { actionId: 'addNote', args: refund } });
    expect(parseRefundRequest(action)).toBeNull();
  });

  it.each([
    ['nothing is stored', {}],
    ['the amount is a text', { ...refund, amountMinor: '41050' }],
    ['the amount is no whole number', { ...refund, amountMinor: 410.5 }],
    ['the currency is not known', { ...refund, currency: 'JPY' }],
    ['there is a value it does not know', { ...refund, note: 'x' }],
  ])('reads no refund when %s', (_, args) => {
    expect(parseRefundRequest(createApprovalRequest({ action: { args } }).action)).toBeNull();
  });
});
