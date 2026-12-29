import {
  newId,
  type ActionOffer,
  type ActionRecord,
  type ActionRef,
  type ActionStatus,
  type SessionActionsResponse,
} from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { sessionId } from '../testing/fake-event-source';
import { rejectionEnd, type PendingRejection } from './rejection-end';

const refund = (amountMinor: number) =>
  ({
    actionId: 'issueRefund',
    args: { orderId: 'HG-1002', amountMinor, currency: 'USD' },
  }) as const satisfies ActionRef;
const REFUND = refund(600);
const SUMMARY = 'Refund 6.00 USD on order HG-1002';

const record = (status: ActionStatus, patch: Partial<ActionRecord> = {}): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  ...REFUND,
  status,
  summary: SUMMARY,
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
  createdAt: '2026-12-11T09:05:00.000Z',
  executedAt: null,
  denialReason: null,
  decisionReason: null,
  approval: null,
  ...patch,
});

const offer = (blocked: ActionOffer['blocked'], patch: Partial<ActionOffer> = {}): ActionOffer => ({
  elementId: 'refund',
  ...REFUND,
  summary: SUMMARY,
  requiredRole: 'tier2',
  blocked,
  ...patch,
});

const known = (
  offers: readonly ActionOffer[],
  ...actions: ActionRecord[]
): SessionActionsResponse => ({ surfaceRev: 1, offers: [...offers], actions });

const rejecting = (
  source: PendingRejection['source'],
  requestId: string | null,
): PendingRejection => ({
  interaction: {
    surfaceId: 'case-view',
    rev: 1,
    elementId: 'refund',
    event: 'reject',
    route: 'agent',
    payload: null,
    clientEventId: globalThis.crypto.randomUUID(),
  },
  source,
  requestId,
  offer: REFUND,
  summary: SUMMARY,
});

describe('the reject of a waiting request', () => {
  it.each([
    ['executing', 'This request was approved and is being carried out.'],
    ['failed', 'This request was approved, but the action failed and changed nothing.'],
    ['denied', 'The server denied this request.'],
    ['rejected', 'This request was already rejected.'],
    ['expired', 'This request expired.'],
  ] as const)('ends once the request is %s, and says so', (status, words) => {
    const request = record(status);

    expect(rejectionEnd(rejecting('panel', request.id), known([], request))).toBe(words);
  });

  it('goes on while the request waits, whatever became of another one for the same action', () => {
    const waiting = record('pending_approval');
    const earlier = [record('executed'), record('rejected'), record('expired')];

    expect(rejectionEnd(rejecting('panel', waiting.id), known([], ...earlier, waiting))).toBeNull();
  });

  it('goes on when the last read does not list the request', () => {
    const other = record('executed');

    expect(rejectionEnd(rejecting('panel', newId('actionRecord')), known([], other))).toBeNull();
  });
});

describe('the reject of a proposal', () => {
  const card = rejecting('card', null);

  it('goes on while the card still offers it, after an older rejection of the same proposal', () => {
    expect(rejectionEnd(card, known([offer(null)], record('rejected')))).toBeNull();
  });

  it('goes on when only another amount or another card was requested or rejected', () => {
    const otherAmount = refund(400);

    expect(
      rejectionEnd(
        card,
        known(
          [
            offer('already_requested', otherAmount),
            offer('already_requested', { elementId: 'second' }),
          ],
          record('rejected', otherAmount),
          record('rejected', { elementId: 'second' }),
          record('executed', otherAmount),
        ),
      ),
    ).toBeNull();
  });

  it('does not take a request that an approver rejected for a rejected proposal', () => {
    const request = record('rejected', {
      approval: {
        id: newId('approval'),
        requiredRole: 'tier2',
        status: 'rejected',
        expiresAt: '2026-12-12T09:05:00.000Z',
        decidedBy: { userId: globalThis.crypto.randomUUID(), name: 'Mona Manager' },
        decidedAt: '2026-12-11T10:00:00.000Z',
        reason: 'No.',
      },
    });

    expect(rejectionEnd(card, known([], request))).toBeNull();
  });
});
