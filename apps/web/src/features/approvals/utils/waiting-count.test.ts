import type { ApprovalItem, ListApprovalsResponse } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { waitingCountLabel } from './waiting-count';

const ME = globalThis.crypto.randomUUID();
const SOMEONE = globalThis.crypto.randomUUID();

const requestBy = (requester: string): ApprovalItem =>
  createApprovalRequest({
    caseRef: 'HG-1001',
    action: {
      args: {},
      summary: null,
      requestedBy: { userId: requester, name: 'Someone' },
      approval: null,
    },
  });

const page = (requesters: readonly string[], more = false): ListApprovalsResponse => ({
  items: requesters.map(requestBy),
  nextCursor: more ? 'next' : null,
});

const loaded = (data: ListApprovalsResponse) => ({ data, isError: false });

describe('the waiting count', () => {
  it('counts what others asked for', () => {
    expect(waitingCountLabel(loaded(page([SOMEONE, SOMEONE])), ME)).toBe('2');
  });

  it("leaves out the person's own requests, which someone else must decide", () => {
    expect(waitingCountLabel(loaded(page([ME, SOMEONE, ME])), ME)).toBe('1');
  });

  it('shows nothing at zero', () => {
    expect(waitingCountLabel(loaded(page([])), ME)).toBeNull();
    expect(waitingCountLabel(loaded(page([ME, ME])), ME)).toBeNull();
  });

  it('shows nothing while loading, or before the person is known', () => {
    expect(waitingCountLabel({ data: undefined, isError: false }, ME)).toBeNull();
    expect(waitingCountLabel(loaded(page([SOMEONE])), undefined)).toBeNull();
  });

  it('shows nothing after an error, even with an older answer in the cache', () => {
    expect(waitingCountLabel({ data: undefined, isError: true }, ME)).toBeNull();
    expect(waitingCountLabel({ data: page([SOMEONE, SOMEONE]), isError: true }, ME)).toBeNull();
  });

  it('says "or more" when the answer is only the first page, never a false total', () => {
    const full = Array.from({ length: 100 }, () => SOMEONE);
    expect(waitingCountLabel(loaded(page(full, true)), ME)).toBe('100+');
    expect(waitingCountLabel(loaded(page([...full.slice(3), ME, ME, ME], true)), ME)).toBe('97+');
    expect(waitingCountLabel(loaded(page([ME], true)), ME)).toBeNull();
  });
});
