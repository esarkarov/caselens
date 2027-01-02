import { describe, expect, it } from 'vitest';

import type { DecisionStanding } from '../models/decision-standing';
import type { SignedInPerson } from '../models/signed-in-person';
import { createApprovalRequest } from '../testing/approval-request';
import { decidedApprovalOf, standingOf } from './decision-rules';
import { describeClosedReason } from './decision-words';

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
