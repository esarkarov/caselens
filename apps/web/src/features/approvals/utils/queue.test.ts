import { describe, expect, it } from 'vitest';

import { ApiError } from '@/shared/api-client';

import { QUEUE_TABS } from '../constants/queue-tabs';
import type { ApprovalRequest, ApprovalsPage } from '../models/approval-request';
import type { SignedInPerson } from '../models/decision';
import type { UnconfirmedDecision } from '../models/queue';
import { createApprovalRequest } from '../testing/approval-request';
import {
  countUndecided,
  createQueueRows,
  describePastRequests,
  describeWaitingRequests,
  findKindInFlight,
  findTab,
  getTabAddress,
  getWaitingCountLabel,
  hasLeftQueue,
  isAccessRefused,
  isRoleRefused,
  orderRequests,
} from './queue';

const NOW = Date.parse('2026-12-14T12:00:00.000Z');
const NONE_ANSWERED: ReadonlySet<string> = new Set();
const manager: SignedInPerson = { userId: globalThis.crypto.randomUUID(), role: 'manager' };

const late = createApprovalRequest({ approval: { expiresAt: '2026-12-16T00:00:00.000Z' } });
const soon = createApprovalRequest({ approval: { expiresAt: '2026-12-15T00:00:00.000Z' } });
const alsoSoon = createApprovalRequest({ approval: { expiresAt: '2026-12-15T00:00:00.000Z' } });
const expired = createApprovalRequest({ approval: { expiresAt: '2026-12-14T00:00:00.000Z' } });
const withoutApproval = createApprovalRequest({ action: { approval: null } });
const own = createApprovalRequest({
  action: { requestedBy: { userId: manager.userId, name: 'Casey Manager' } },
});

function createWholeList(...requests: ApprovalRequest[]): ApprovalsPage {
  return { requests, isComplete: true };
}

function createFirstPage(...requests: ApprovalRequest[]): ApprovalsPage {
  return { requests, isComplete: false };
}

describe('a failed read of the queue', () => {
  function createApiError(status: number) {
    return new ApiError(status, { error: { code: 'refused', message: 'Refused', requestId: 'r' } });
  }

  it.each([
    ['a 401, after which the session is over', createApiError(401), true, false],
    ['a 403 for the role', createApiError(403), true, true],
    ['a 404', createApiError(404), false, false],
    ['a 500', createApiError(500), false, false],
    ['no answer', new TypeError('Failed to fetch'), false, false],
    ['no failure', null, false, false],
  ])('tells whether access and only the role is refused: %s', (_, error, access, role) => {
    expect(isAccessRefused(error)).toBe(access);
    expect(isRoleRefused(error)).toBe(role);
  });
});

describe('the tabs of the queue', () => {
  it('stand in a fixed order', () => {
    expect(QUEUE_TABS.map(({ label }) => label)).toEqual([
      'Waiting',
      'Approved',
      'Rejected',
      'Expired',
    ]);
  });

  it.each([
    ['pending', '/approvals'],
    ['approved', '/approvals?status=approved'],
    ['rejected', '/approvals?status=rejected'],
    ['expired', '/approvals?status=expired'],
  ] as const)('give %s an address that leads back to it', (status, address) => {
    expect(getTabAddress(status)).toBe(address);
    const addressStatus = new URL(address, 'https://caselens.test').searchParams.get('status');
    expect(findTab(addressStatus).status).toBe(status);
  });

  it.each(['', 'APPROVED', 'unknown'])('take the address status "%s" as Waiting', (status) => {
    expect(findTab(status).status).toBe('pending');
  });
});

describe('orderRequests', () => {
  it('puts the soonest expiry first, and a request without one before all', () => {
    const requests = [late, soon, withoutApproval];
    expect(orderRequests('pending', { requests, isComplete: true })).toEqual([
      withoutApproval,
      soon,
      late,
    ]);
    expect(requests, 'the cached answer stays as it is').toEqual([late, soon, withoutApproval]);
  });

  it('keeps the server order of two that expire together', () => {
    expect(orderRequests('pending', createWholeList(late, alsoSoon, soon))).toEqual([
      alsoSoon,
      soon,
      late,
    ]);
  });

  it('keeps the server order of a first page', () => {
    expect(orderRequests('pending', createFirstPage(late, soon))).toEqual([late, soon]);
  });

  it.each(['approved', 'rejected', 'expired'] as const)(
    'keeps the server order of %s requests',
    (status) => {
      expect(orderRequests(status, createWholeList(late, soon))).toEqual([late, soon]);
    },
  );
});

describe('createQueueRows', () => {
  it('orders the requests and says for each what this person can do', () => {
    const page = createWholeList(late, soon);
    expect(createQueueRows('pending', page, manager, NONE_ANSWERED, NOW)).toEqual([
      { approvalRequest: soon, standing: { kind: 'open' } },
      { approvalRequest: late, standing: { kind: 'open' } },
    ]);
  });

  it('keeps the server order of a first page', () => {
    const page = createFirstPage(late, soon);
    const rows = createQueueRows('pending', page, manager, NONE_ANSWERED, NOW);
    expect(rows.map(({ approvalRequest }) => approvalRequest)).toEqual([late, soon]);
  });

  it('closes a request that the server already answered for', () => {
    const answeredRequestIds = new Set([soon.id]);
    const page = createWholeList(soon);
    expect(createQueueRows('pending', page, manager, answeredRequestIds, NOW)).toEqual([
      { approvalRequest: soon, standing: { kind: 'closed', reason: 'already_answered' } },
    ]);
  });
});

describe('findKindInFlight', () => {
  const decisionInFlight = { requestId: soon.id, kind: 'reject' } as const;

  it('is the decision that is on its way for this request', () => {
    expect(findKindInFlight(soon, decisionInFlight)).toBe('reject');
  });

  it.each([
    ['it is for another request', late, decisionInFlight],
    ['nothing is on its way', soon, null],
    ['the request has no approval', withoutApproval, decisionInFlight],
    ['neither is there', withoutApproval, null],
  ])('is null when %s', (_, approvalRequest, inFlight) => {
    expect(findKindInFlight(approvalRequest, inFlight)).toBeNull();
  });
});

describe('hasLeftQueue', () => {
  const unconfirmedDecision: UnconfirmedDecision = { approvalRequest: late, kind: 'reject' };

  it('is true when the whole Waiting list no longer has the request', () => {
    expect(hasLeftQueue(unconfirmedDecision, 'pending', createWholeList(soon))).toBe(true);
    expect(hasLeftQueue(unconfirmedDecision, 'pending', createWholeList())).toBe(true);
  });

  it.each([
    ['no decision was started', null, 'pending', createWholeList(soon)],
    ['the request is listed', unconfirmedDecision, 'pending', createWholeList(soon, late)],
    ['only a first page is there', unconfirmedDecision, 'pending', createFirstPage(soon)],
    ['nothing was read yet', unconfirmedDecision, 'pending', undefined],
    ['another tab is open', unconfirmedDecision, 'approved', createWholeList(soon)],
  ] as const)('is false when %s', (_, decision, status, approvalsPage) => {
    expect(hasLeftQueue(decision, status, approvalsPage)).toBe(false);
  });
});

describe('countUndecided', () => {
  it.each([
    ['none', [], 0],
    ['an expired one', [expired], 0],
    ["the person's own", [own], 1],
    ['all kinds', [late, expired, own, soon], 3],
  ])('counts the requests that still wait: %s', (_, requests, count) => {
    const page = createWholeList(...requests);
    const rows = createQueueRows('pending', page, manager, NONE_ANSWERED, NOW);
    expect(countUndecided(rows)).toBe(count);
  });
});

describe('describeWaitingRequests', () => {
  const MORE = 'Only the oldest are listed; the next ones follow as these are decided.';

  it.each([
    [0, 'No request is waiting for a decision.'],
    [1, '1 request is waiting for a decision.'],
    [2, '2 requests are waiting for a decision.'],
  ])('counts %i, and says when only a part is listed', (count, text) => {
    expect(describeWaitingRequests(count, true)).toBe(text);
    expect(describeWaitingRequests(count, false)).toBe(`${text} ${MORE}`);
  });
});

describe('describePastRequests', () => {
  it.each([
    [1, '1 request.'],
    [2, '2 requests, the oldest first.'],
  ])('counts %i, and says when only a part is listed', (count, text) => {
    expect(describePastRequests(count, true)).toBe(text);
    expect(describePastRequests(count, false)).toBe(`${text} Only the oldest are listed.`);
  });
});

describe('getWaitingCountLabel', () => {
  const ME = globalThis.crypto.randomUUID();
  const SOMEONE = globalThis.crypto.randomUUID();

  function createRequestBy(userId: string) {
    return createApprovalRequest({
      caseRef: 'HG-1001',
      action: {
        args: {},
        summary: null,
        requestedBy: { userId, name: 'Someone' },
        approval: null,
      },
    });
  }

  function createReading(userIds: readonly string[], isComplete = true) {
    return { data: { requests: userIds.map(createRequestBy), isComplete }, isError: false };
  }

  it('counts what others asked for', () => {
    expect(getWaitingCountLabel(createReading([SOMEONE, SOMEONE]), ME)).toBe('2');
  });

  it("leaves out the person's own requests, which someone else must decide", () => {
    expect(getWaitingCountLabel(createReading([ME, SOMEONE, ME]), ME)).toBe('1');
  });

  it('shows nothing at zero', () => {
    expect(getWaitingCountLabel(createReading([]), ME)).toBeNull();
    expect(getWaitingCountLabel(createReading([ME, ME]), ME)).toBeNull();
  });

  it('shows nothing while loading, or before the person is known', () => {
    expect(getWaitingCountLabel({ data: undefined, isError: false }, ME)).toBeNull();
    expect(getWaitingCountLabel(createReading([SOMEONE]), undefined)).toBeNull();
  });

  it('shows nothing after an error, even with an older answer in the cache', () => {
    const { data } = createReading([SOMEONE, SOMEONE]);
    expect(getWaitingCountLabel({ data: undefined, isError: true }, ME)).toBeNull();
    expect(getWaitingCountLabel({ data, isError: true }, ME)).toBeNull();
  });

  it('says "or more" when the answer is only the first page, never a false total', () => {
    const full = Array.from({ length: 100 }, () => SOMEONE);
    expect(getWaitingCountLabel(createReading(full, false), ME)).toBe('100+');
    const withOwn = [...full.slice(3), ME, ME, ME];
    expect(getWaitingCountLabel(createReading(withOwn, false), ME)).toBe('97+');
    expect(getWaitingCountLabel(createReading([ME], false), ME)).toBeNull();
  });
});
