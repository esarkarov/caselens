import { describe, expect, it } from 'vitest';

import { inWords } from './display-words';

describe('inWords', () => {
  it.each([
    ['label_created', 'Label created'],
    ['picked_up', 'Picked up'],
    ['arrived_at_hub', 'Arrived at hub'],
    ['delayed', 'Delayed'],
    ['out_for_delivery', 'Out for delivery'],
    ['delivered', 'Delivered'],
    ['held_by_customs', 'Held by customs'],
    ['Weather hold', 'Weather hold'],
  ])('shows the shipment status %s as %s', (status, words) => {
    expect(inWords('getShipmentEvents', { status, note: 'left_as_it_is' })).toEqual({
      status: words,
      note: 'left_as_it_is',
    });
  });

  it.each([
    ['order', 'Order'],
    ['security', 'Security'],
    ['store_credit', 'Store credit'],
  ])('shows the history kind %s as %s', (kind, words) => {
    expect(inWords('getCustomerHistory', { kind, ref: 'SEC_1' })).toEqual({
      kind: words,
      ref: 'SEC_1',
    });
  });

  it('leaves other lookups, missing columns and values that are no text alone', () => {
    expect(inWords('getOrder', { status: 'in_transit' })).toEqual({ status: 'in_transit' });
    expect(inWords('getShipmentEvents', { at: 'x' })).toEqual({ at: 'x' });
    expect(inWords('getShipmentEvents', { status: null })).toEqual({ status: null });
    expect(inWords('getShipmentEvents', { status: '' })).toEqual({ status: '' });
    expect(inWords('constructor', { status: 'picked_up' })).toEqual({ status: 'picked_up' });
  });

  it('does not change the stored row', () => {
    const row = Object.freeze({ status: 'picked_up' });
    inWords('getShipmentEvents', row);
    expect(row).toEqual({ status: 'picked_up' });
  });
});
