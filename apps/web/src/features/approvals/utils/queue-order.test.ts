import { newId, type ActionRecord, type ApprovalItem } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { orderRequests } from './queue-order';

function request(expiresAt: string | null): ApprovalItem {
  const approval: ActionRecord['approval'] =
    expiresAt === null
      ? null
      : {
          id: newId('approval'),
          requiredRole: 'tier2',
          status: 'pending',
          expiresAt,
          decidedBy: null,
          decidedAt: null,
          reason: null,
        };
  return {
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
      requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Avery Tier1' },
      createdAt: '2026-12-14T09:30:00.000Z',
      executedAt: null,
      denialReason: null,
      decisionReason: null,
      approval,
    },
  };
}

const late = request('2026-12-16T00:00:00.000Z');
const soon = request('2026-12-15T00:00:00.000Z');
const alsoSoon = request('2026-12-15T00:00:00.000Z');
const unknown = request(null);

describe('orderRequests', () => {
  it('puts the soonest expiry first, and a request without one before all', () => {
    const items = [late, soon, unknown];
    expect(orderRequests('pending', { items, nextCursor: null })).toEqual([unknown, soon, late]);
    expect(items, 'the cached answer stays as it is').toEqual([late, soon, unknown]);
  });

  it('keeps the server order of two that expire together', () => {
    expect(orderRequests('pending', { items: [late, alsoSoon, soon], nextCursor: null })).toEqual([
      alsoSoon,
      soon,
      late,
    ]);
  });

  it('keeps the server order of a first page', () => {
    expect(orderRequests('pending', { items: [late, soon], nextCursor: 'more' })).toEqual([
      late,
      soon,
    ]);
  });

  it.each(['approved', 'rejected', 'expired'] as const)(
    'keeps the server order of %s requests',
    (status) => {
      expect(orderRequests(status, { items: [late, soon], nextCursor: null })).toEqual([
        late,
        soon,
      ]);
    },
  );
});
