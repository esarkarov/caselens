import { describe, expect, it } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { isWholeList, orderRequests } from './queue-order';

const late = createApprovalRequest({ approval: { expiresAt: '2026-12-16T00:00:00.000Z' } });
const soon = createApprovalRequest({ approval: { expiresAt: '2026-12-15T00:00:00.000Z' } });
const alsoSoon = createApprovalRequest({ approval: { expiresAt: '2026-12-15T00:00:00.000Z' } });
const unknown = createApprovalRequest({ action: { approval: null } });

describe('isWholeList', () => {
  it.each([
    ['the last page', null, true],
    ['a first page with more behind it', 'more', false],
  ])('of %s', (_, nextCursor, expected) => {
    expect(isWholeList({ items: [late], nextCursor })).toBe(expected);
  });
});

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
