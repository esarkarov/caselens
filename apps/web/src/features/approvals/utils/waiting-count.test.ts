import { newId, type ApprovalItem, type ListApprovalsResponse } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { waitingCount } from './waiting-count';

const ME = globalThis.crypto.randomUUID();
const SOMEONE = globalThis.crypto.randomUUID();

const item = (requester: string): ApprovalItem => ({
  caseId: newId('case'),
  caseRef: 'HG-1001',
  action: {
    id: newId('actionRecord'),
    sessionId: newId('session'),
    elementId: 'refund',
    actionId: 'issueRefund',
    args: {},
    status: 'pending_approval',
    summary: null,
    requestedBy: { userId: requester, name: 'Someone' },
    createdAt: '2026-12-14T09:30:00.000Z',
    executedAt: null,
    denialReason: null,
    decisionReason: null,
    approval: null,
  },
});

const page = (requesters: readonly string[], more = false): ListApprovalsResponse => ({
  items: requesters.map(item),
  nextCursor: more ? 'next' : null,
});

const loaded = (data: ListApprovalsResponse) => ({ data, isError: false });

describe('the waiting count', () => {
  it('counts what others asked for', () => {
    expect(waitingCount(loaded(page([SOMEONE, SOMEONE])), ME)).toBe('2');
  });

  it("leaves out the person's own requests, which someone else must decide", () => {
    expect(waitingCount(loaded(page([ME, SOMEONE, ME])), ME)).toBe('1');
  });

  it('shows nothing at zero', () => {
    expect(waitingCount(loaded(page([])), ME)).toBeNull();
    expect(waitingCount(loaded(page([ME, ME])), ME)).toBeNull();
  });

  it('shows nothing while loading, or before the person is known', () => {
    expect(waitingCount({ data: undefined, isError: false }, ME)).toBeNull();
    expect(waitingCount(loaded(page([SOMEONE])), undefined)).toBeNull();
  });

  it('shows nothing after an error, even with an older answer in the cache', () => {
    expect(waitingCount({ data: undefined, isError: true }, ME)).toBeNull();
    expect(waitingCount({ data: page([SOMEONE, SOMEONE]), isError: true }, ME)).toBeNull();
  });

  it('says "or more" when the answer is only the first page, never a false total', () => {
    const full = Array.from({ length: 100 }, () => SOMEONE);
    expect(waitingCount(loaded(page(full, true)), ME)).toBe('100+');
    expect(waitingCount(loaded(page([...full.slice(3), ME, ME, ME], true)), ME)).toBe('97+');
    expect(waitingCount(loaded(page([ME], true)), ME)).toBeNull();
  });
});
