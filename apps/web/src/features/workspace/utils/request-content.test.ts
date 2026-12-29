import type { ActionRequest, Interaction, Surface } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import type { Pending } from '../models/pending-request';
import { rationaleOf, reasonOf, sameInteraction, sameRequest } from './request-content';

const request: ActionRequest = {
  idempotencyKey: globalThis.crypto.randomUUID(),
  surfaceId: 'case-view',
  elementId: 'refund',
  args: { orderId: 'HG-1002', amountMinor: 600, currency: 'USD' },
  surfaceRev: 3,
};
const interaction: Interaction = {
  surfaceId: 'case-view',
  rev: 3,
  elementId: 'refund',
  event: 'reject',
  route: 'agent',
  payload: { actionId: 'issueRefund', reason: 'Wrong order' },
  clientEventId: globalThis.crypto.randomUUID(),
};

describe('sameRequest', () => {
  it('goes by the content: another key or another order of the values is the same request', () => {
    const again = {
      ...request,
      idempotencyKey: globalThis.crypto.randomUUID(),
      args: { currency: 'USD', amountMinor: 600, orderId: 'HG-1002' },
    };

    expect(sameRequest(again, request)).toBe(true);
  });

  it.each<[string, Partial<ActionRequest>]>([
    ['amount', { args: { ...request.args, amountMinor: 601 } }],
    ['card', { elementId: 'second' }],
    ['revision', { surfaceRev: 4 }],
    ['view', { surfaceId: 'other-view' }],
  ])('is another request with another %s', (_what, change) => {
    expect(sameRequest({ ...request, ...change }, request)).toBe(false);
  });
});

describe('sameInteraction', () => {
  it('goes by the content: another event id is the same interaction', () => {
    const again = { ...interaction, clientEventId: globalThis.crypto.randomUUID() };

    expect(sameInteraction(again, interaction)).toBe(true);
  });

  it.each<[string, Partial<Interaction>]>([
    ['reason', { payload: { actionId: 'issueRefund', reason: 'Duplicate' } }],
    ['card', { elementId: 'second' }],
    ['event', { event: 'submit' }],
    ['revision', { rev: 4 }],
    ['view', { surfaceId: 'other-view' }],
  ])('is another interaction with another %s', (_what, change) => {
    expect(sameInteraction({ ...interaction, ...change }, interaction)).toBe(false);
  });
});

describe('reasonOf', () => {
  const agent = (change: Partial<Interaction> = {}): Pending => ({
    route: 'agent',
    interaction: { ...interaction, ...change },
    offerKey: null,
    summary: null,
  });

  it('gives back what the person typed for a reject', () => {
    expect(reasonOf(agent())).toBe('Wrong order');
  });

  it.each<[string, Pending]>([
    ['another event, whatever it carries', agent({ event: 'submit' })],
    ['a reject without values', agent({ payload: null })],
    ['a reject without a reason', agent({ payload: { actionId: 'issueRefund' } })],
    ['a reason that is no text', agent({ payload: { reason: 5 } })],
    ['an action', { route: 'action', body: request, offerKey: 'refund', summary: null }],
  ])('has none for %s', (_what, pending) => {
    expect(reasonOf(pending)).toBeNull();
  });
});

describe('rationaleOf', () => {
  const surface = (rationale: string | number): Surface => ({
    schemaVersion: 1,
    catalogVersion: '2026.12',
    surfaceId: 'case-view',
    rev: 3,
    root: 'refund',
    elements: { refund: { id: 'refund', type: 'ApprovalCard', v: 1, props: { rationale } } },
    state: {},
  });

  it('is the text of the card, and null without a card or a text', () => {
    expect(rationaleOf(surface('It was late.'), 'refund')).toBe('It was late.');
    expect(rationaleOf(surface('It was late.'), 'gone')).toBeNull();
    expect(rationaleOf(surface(5), 'refund')).toBeNull();
  });
});
