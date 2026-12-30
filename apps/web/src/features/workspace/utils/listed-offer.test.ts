import type { ActionOffer, ActionRef, SessionActionsResponse } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { listedOffer } from './listed-offer';

const refund = (amountMinor: number) =>
  ({
    actionId: 'issueRefund',
    args: { orderId: 'HG-1002', amountMinor, currency: 'USD' },
  }) as const satisfies ActionRef;

const listed = (
  elementId: string,
  amountMinor: number,
  blocked: ActionOffer['blocked'] = null,
): ActionOffer => ({
  elementId,
  ...refund(amountMinor),
  summary: null,
  requiredRole: null,
  blocked,
});

const read = (...offers: ActionOffer[]): SessionActionsResponse => ({
  surfaceRev: 1,
  offers,
  actions: [],
});

describe('listedOffer', () => {
  it('finds the offer of this card among others, blocked or not', () => {
    const wanted = listed('refund', 600, 'case_closed');
    const known = read(listed('other', 600), listed('refund', 700), wanted);

    expect(listedOffer(known, 'refund', refund(600))).toBe(wanted);
  });

  it('compares the values, whatever the order of their names', () => {
    const wanted = listed('refund', 600);
    const sameValues: ActionRef = {
      actionId: 'issueRefund',
      args: { currency: 'USD', amountMinor: 600, orderId: 'HG-1002' },
    };

    expect(listedOffer(read(wanted), 'refund', sameValues)).toBe(wanted);
  });

  it.each<[string, SessionActionsResponse | undefined]>([
    ['nothing was read yet', undefined],
    ['nothing is offered', read()],
    ['only another card offers it', read(listed('other', 600))],
    ['the card offers another amount', read(listed('refund', 700))],
  ])('finds nothing when %s', (_case, known) => {
    expect(listedOffer(known, 'refund', refund(600))).toBeNull();
  });
});
