import type { ActionRef, Surface } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { offerAt, offerKeyOf, sameOffer } from './offer';

const offer: ActionRef = { actionId: 'issueRefund', args: { orderId: '1002', amountMinor: 5700 } };
const reordered: ActionRef = {
  actionId: 'issueRefund',
  args: { amountMinor: 5700, orderId: '1002' },
};
const other: ActionRef = { actionId: 'issueRefund', args: { orderId: '1002', amountMinor: 5800 } };

const surface = {
  surfaceId: 'case-view',
  rev: 3,
  elements: {
    card: { props: { action: offer } },
    text: { props: { text: 'No action here.' } },
    broken: { props: { action: { actionId: 'issueRefund' } } },
  },
} as unknown as Surface;

describe('offerAt', () => {
  it('reads the action a card offers', () => {
    expect(offerAt(surface, 'card')).toEqual(offer);
  });

  it.each(['text', 'broken', 'missing', 'constructor'])('gives null for %s', (elementId) => {
    expect(offerAt(surface, elementId)).toBeNull();
  });

  it('gives null without a surface', () => {
    expect(offerAt(null, 'card')).toBeNull();
  });
});

describe('sameOffer', () => {
  it('compares the action and its values, not the order of the keys', () => {
    expect(sameOffer(offer, reordered)).toBe(true);
    expect(sameOffer(offer, other)).toBe(false);
    expect(sameOffer(offer, { ...offer, actionId: 'sendReply' })).toBe(false);
  });
});

describe('offerKeyOf', () => {
  it('is equal for the same offer and changes with the revision and the values', () => {
    const key = offerKeyOf(surface, offer);
    expect(offerKeyOf(surface, reordered)).toBe(key);
    expect(offerKeyOf(surface, other)).not.toBe(key);
    expect(offerKeyOf({ ...surface, rev: 4 }, offer)).not.toBe(key);
  });
});
