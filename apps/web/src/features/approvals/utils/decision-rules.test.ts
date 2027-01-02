import { describe, expect, it } from 'vitest';

import type { DecisionStanding } from '../models/decision-standing';
import type { SignedInPerson } from '../models/signed-in-person';
import { createApprovalRequest } from '../testing/approval-request';
import { describeClosedReason } from './decision-control-words';
import {
  decidedApprovalOf,
  decisionReasonOf,
  isDescribedByServer,
  isWithdrawn,
  standingOf,
} from './decision-rules';

const EXPIRES_AT = Date.parse('2026-12-15T09:30:00.000Z');
const BEFORE = EXPIRES_AT - 1;
const NONE_SETTLED: ReadonlySet<string> = new Set();

const tier2: SignedInPerson = { userId: globalThis.crypto.randomUUID(), role: 'tier2' };
const requestedByTier2 = { requestedBy: { userId: tier2.userId, name: 'Blair Tier2' } };

const NO_APPROVAL = 'This request has no approval to decide.';
const ALREADY_ANSWERED = 'The server already answered for this request.';
const EXPIRED = 'Expired. It can no longer be decided.';
const ALREADY_DECIDED = 'Already decided.';

/** The standing with the sentence that the page shows for its reason. */
const worded = (standing: DecisionStanding) =>
  standing.kind === 'closed'
    ? { kind: standing.kind, why: describeClosedReason(standing.reason) }
    : standing;

describe('standingOf', () => {
  it('is open for a person with the needed role', () => {
    expect(standingOf(createApprovalRequest(), tier2, NONE_SETTLED, BEFORE)).toEqual({
      kind: 'open',
    });
  });

  it('lets a person below the needed role only reject', () => {
    const request = createApprovalRequest({ approval: { requiredRole: 'manager' } });
    expect(standingOf(request, tier2, NONE_SETTLED, BEFORE)).toEqual({
      kind: 'reject_only',
      requiredRole: 'manager',
    });
  });

  it.each(['tier2', 'manager'] as const)(
    'lets nobody decide their own request, when it needs %s',
    (requiredRole) => {
      const request = createApprovalRequest({
        action: requestedByTier2,
        approval: { requiredRole },
      });
      expect(standingOf(request, tier2, NONE_SETTLED, BEFORE)).toEqual({
        kind: 'own',
        requiredRole,
      });
    },
  );

  it.each([
    ['has no approval', { action: { approval: null } }, BEFORE, NO_APPROVAL],
    ['expires at this moment', {}, EXPIRES_AT, EXPIRED],
    ['is marked expired', { approval: { status: 'expired' } }, BEFORE, EXPIRED],
    ['is approved', { approval: { status: 'approved' } }, BEFORE, ALREADY_DECIDED],
    ['is rejected', { approval: { status: 'rejected' } }, BEFORE, ALREADY_DECIDED],
    ['is being carried out', { action: { status: 'executing' } }, BEFORE, ALREADY_DECIDED],
  ] as const)('is closed when the request %s', (_, changes, now, why) => {
    expect(worded(standingOf(createApprovalRequest(changes), tier2, NONE_SETTLED, now))).toEqual({
      kind: 'closed',
      why,
    });
  });

  describe('when several reasons apply', () => {
    it('names the answer of the server before the expiry', () => {
      const request = createApprovalRequest();
      const settled = new Set([request.action.approval?.id ?? '']);
      expect(worded(standingOf(request, tier2, settled, EXPIRES_AT))).toEqual({
        kind: 'closed',
        why: ALREADY_ANSWERED,
      });
    });

    it('names the expiry before the decision', () => {
      const request = createApprovalRequest({ approval: { status: 'approved' } });
      expect(worded(standingOf(request, tier2, NONE_SETTLED, EXPIRES_AT))).toEqual({
        kind: 'closed',
        why: EXPIRED,
      });
    });

    it('names the decision before the person who sent the request', () => {
      const request = createApprovalRequest({
        action: requestedByTier2,
        approval: { status: 'rejected' },
      });
      expect(worded(standingOf(request, tier2, NONE_SETTLED, BEFORE))).toEqual({
        kind: 'closed',
        why: ALREADY_DECIDED,
      });
    });
  });
});

describe('decidedApprovalOf', () => {
  it.each(['approved', 'rejected', 'expired'] as const)('is the approval that is %s', (status) => {
    const { action } = createApprovalRequest({ approval: { status } });
    expect(decidedApprovalOf(action)).toBe(action.approval);
  });

  it.each([
    ['still waits', {}],
    ['has no approval', { action: { approval: null } }],
  ])('is null for a request that %s', (_, changes) => {
    expect(decidedApprovalOf(createApprovalRequest(changes).action)).toBeNull();
  });
});

describe('isWithdrawn', () => {
  const requestedBy = { userId: globalThis.crypto.randomUUID(), name: 'Avery Tier1' };
  const approver = { userId: globalThis.crypto.randomUUID(), name: 'Casey Manager' };

  it.each([
    ['the requester decided it', { status: 'rejected', decidedBy: requestedBy }, true],
    ['an approver decided it', { status: 'rejected', decidedBy: approver }, false],
    ['nobody is named', { status: 'expired', decidedBy: null }, false],
    ['it still waits', { status: 'pending', decidedBy: null }, false],
  ] as const)('of a request when %s', (_, approval, expected) => {
    const { action } = createApprovalRequest({ action: { requestedBy }, approval });
    expect(isWithdrawn(action)).toBe(expected);
  });

  it('is false for a request without an approval', () => {
    const { action } = createApprovalRequest({ action: { requestedBy, approval: null } });
    expect(isWithdrawn(action)).toBe(false);
  });
});

describe('decisionReasonOf', () => {
  it.each([
    ["the approver's", 'No photo', null, 'No photo'],
    ["the requester's", null, 'My mistake', 'My mistake'],
    ["the approver's before the requester's", 'No photo', 'My mistake', 'No photo'],
    ['none', null, null, null],
  ])('is %s', (_, reason, decisionReason, expected) => {
    const { action } = createApprovalRequest({
      action: { status: 'rejected', decisionReason },
      approval: { status: 'rejected', reason },
    });
    expect(decisionReasonOf(action)).toBe(expected);
  });
});

describe('isDescribedByServer', () => {
  it.each([
    ['Refund 57.00 USD on order ORD-91C0D4', true],
    [null, false],
  ])('of a request with the summary %s is %s', (summary, expected) => {
    expect(isDescribedByServer(createApprovalRequest({ action: { summary } }).action)).toBe(
      expected,
    );
  });
});
