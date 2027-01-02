import type { ListApprovalsResponse } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import type { SignedInPerson } from '../models/signed-in-person';
import type { UnconfirmedDecision } from '../models/unconfirmed-decision';
import { createApprovalRequest } from '../testing/approval-request';
import { countUndecided, decisionInFlightFor, deriveQueueRows, hasLeftQueue } from './queue-rows';

const NOW = Date.parse('2026-12-14T12:00:00.000Z');
const NONE_SETTLED: ReadonlySet<string> = new Set();
const manager: SignedInPerson = { userId: globalThis.crypto.randomUUID(), role: 'manager' };

const late = createApprovalRequest({ approval: { expiresAt: '2026-12-16T00:00:00.000Z' } });
const soon = createApprovalRequest({ approval: { expiresAt: '2026-12-15T00:00:00.000Z' } });
const expired = createApprovalRequest({ approval: { expiresAt: '2026-12-14T00:00:00.000Z' } });
const own = createApprovalRequest({
  action: { requestedBy: { userId: manager.userId, name: 'Casey Manager' } },
});

const whole = (...items: ListApprovalsResponse['items']) => ({ items, nextCursor: null });
const firstPage = (...items: ListApprovalsResponse['items']) => ({ items, nextCursor: 'more' });
const approvalIdOf = ({ action }: typeof late) => action.approval?.id ?? '';

describe('deriveQueueRows', () => {
  it('orders the requests and says for each what this person can do', () => {
    expect(deriveQueueRows('pending', whole(late, soon), manager, NONE_SETTLED, NOW)).toEqual([
      { approvalRequest: soon, standing: { kind: 'open' } },
      { approvalRequest: late, standing: { kind: 'open' } },
    ]);
  });

  it('keeps the server order of a first page', () => {
    const rows = deriveQueueRows('pending', firstPage(late, soon), manager, NONE_SETTLED, NOW);
    expect(rows.map(({ approvalRequest }) => approvalRequest)).toEqual([late, soon]);
  });

  it('closes a request that the server already answered for', () => {
    const settled = new Set([approvalIdOf(soon)]);
    expect(deriveQueueRows('pending', whole(soon), manager, settled, NOW)).toEqual([
      { approvalRequest: soon, standing: { kind: 'closed', reason: 'already_answered' } },
    ]);
  });
});

describe('decisionInFlightFor', () => {
  const sending = { approvalId: approvalIdOf(soon), decision: 'reject' } as const;
  const withoutApproval = createApprovalRequest({ action: { approval: null } });

  it('is the decision that is on its way for this request', () => {
    expect(decisionInFlightFor(soon, sending)).toBe('reject');
  });

  it.each([
    ['it is for another request', late, sending],
    ['nothing is on its way', soon, null],
    ['the request has no approval', withoutApproval, sending],
    ['neither is there', withoutApproval, null],
  ])('is null when %s', (_, approvalRequest, inFlight) => {
    expect(decisionInFlightFor(approvalRequest, inFlight)).toBeNull();
  });
});

describe('countUndecided', () => {
  it.each([
    ['none', [], 0],
    ['an expired one', [expired], 0],
    ["the person's own", [own], 1],
    ['all kinds', [late, expired, own, soon], 3],
  ])('counts the requests that still wait: %s', (_, items, count) => {
    const rows = deriveQueueRows('pending', whole(...items), manager, NONE_SETTLED, NOW);
    expect(countUndecided(rows)).toBe(count);
  });
});

describe('hasLeftQueue', () => {
  const unconfirmedDecision: UnconfirmedDecision = {
    decision: 'reject',
    approvalRequest: late,
    approvalId: approvalIdOf(late),
  };

  it('is true when the whole Waiting list no longer has the request', () => {
    expect(hasLeftQueue(unconfirmedDecision, 'pending', whole(soon))).toBe(true);
    expect(hasLeftQueue(unconfirmedDecision, 'pending', whole())).toBe(true);
  });

  it.each([
    ['no decision was started', null, 'pending', whole(soon)],
    ['the request is listed', unconfirmedDecision, 'pending', whole(soon, late)],
    ['only a first page is there', unconfirmedDecision, 'pending', firstPage(soon)],
    ['nothing was read yet', unconfirmedDecision, 'pending', undefined],
    ['another tab is open', unconfirmedDecision, 'approved', whole(soon)],
  ] as const)('is false when %s', (_, decision, status, approvalsPage) => {
    expect(hasLeftQueue(decision, status, approvalsPage)).toBe(false);
  });
});
