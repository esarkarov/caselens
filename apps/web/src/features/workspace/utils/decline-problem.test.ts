import {
  newId,
  type ActionOffer,
  type ActionRecord,
  type Interaction,
  type SessionActionsResponse,
} from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { sessionId } from '../testing/fake-event-source';
import { cardChanged, conflictProblem, isStored } from './decline-problem';

const offer = {
  actionId: 'issueRefund',
  args: { orderId: 'ORD-8F3A21', amountMinor: 600, currency: 'USD' },
} as const;

const REASON = 'The parcel arrived.';

const interaction: Interaction = {
  surfaceId: 'case-view',
  rev: 3,
  elementId: 'refund',
  event: 'reject',
  route: 'agent',
  payload: { actionId: 'issueRefund', reason: REASON },
  clientEventId: '0b9f7c52-5c1e-4a51-9a3e-0d6c2f1b7a10',
};

const listed = (
  blocked: ActionOffer['blocked'],
  patch: Partial<ActionOffer> = {},
): ActionOffer => ({
  elementId: 'refund',
  ...offer,
  summary: null,
  requiredRole: null,
  blocked,
  ...patch,
});

const read = (patch: Partial<SessionActionsResponse> = {}): SessionActionsResponse => ({
  surfaceRev: 3,
  offers: [],
  actions: [],
  ...patch,
});

const rejected = (patch: Partial<ActionRecord> = {}): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  ...offer,
  status: 'rejected',
  summary: null,
  requestedBy: { userId: '5d3c1c1e-6f0b-4b7e-8f55-1f0a3f0b9c11', name: 'Tess Tier' },
  createdAt: '2026-12-25T14:00:00.000Z',
  executedAt: null,
  denialReason: null,
  decisionReason: REASON,
  approval: null,
  ...patch,
});

const NOT_STORED = 'The server did not store the rejection. Try again.';
const CHANGED = 'The card changed while you were writing.';

describe('conflictProblem', () => {
  it.each<[string, SessionActionsResponse | null]>([
    ['the second read failed', null],
    ['the card still offers it', read({ offers: [listed(null)] })],
  ])('lets the person try again when %s', (_case, fresh) => {
    expect(conflictProblem(interaction, offer, fresh)).toEqual({
      words: NOT_STORED,
      final: false,
      unknown: false,
    });
  });

  it.each<[string, SessionActionsResponse, string]>([
    ['the view has another revision', read({ surfaceRev: 4, offers: [listed(null)] }), CHANGED],
    ['nothing is offered', read(), CHANGED],
    ['another card offers it', read({ offers: [listed(null, { elementId: 'other' })] }), CHANGED],
    [
      'the card offers another amount',
      read({ offers: [listed(null, { args: { ...offer.args, amountMinor: 700 } })] }),
      CHANGED,
    ],
    [
      'it was requested',
      read({ offers: [listed('already_requested')] }),
      'This action was requested while you were writing.',
    ],
    ['the case is closed', read({ offers: [listed('case_closed')] }), 'The case is closed.'],
    [
      'it is blocked for another reason',
      read({ offers: [listed('unknown_target')] }),
      'This action is no longer available.',
    ],
  ])('is final when %s', (_case, fresh, words) => {
    expect(conflictProblem(interaction, offer, fresh)).toEqual({
      words,
      final: true,
      unknown: false,
    });
  });
});

describe('cardChanged', () => {
  it('is final', () => {
    expect(cardChanged()).toEqual({ words: CHANGED, final: true, unknown: false });
  });
});

describe('isStored', () => {
  it.each<[string, SessionActionsResponse, boolean]>([
    ['the same reason is stored', read({ actions: [rejected()] }), true],
    ['another reason is stored', read({ actions: [rejected({ decisionReason: 'No.' })] }), false],
    ['nothing is stored', read(), false],
    [
      'the card still offers the action',
      read({ offers: [listed(null)], actions: [rejected()] }),
      false,
    ],
  ])('when %s', (_case, fresh, stored) => {
    expect(isStored(interaction, offer, REASON, fresh)).toBe(stored);
  });
});
