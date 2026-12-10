import { newId, type Element, type JsonValue } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { MAX_INTERACTION_CHARS, readInteraction } from './interactions';

const element = (type: string, props: Record<string, JsonValue>): Element => ({
  id: 'el',
  type,
  v: 1,
  props,
});

const FORM = element('Form', {
  title: 'Missing facts',
  statePath: '/answers',
  fields: [
    { kind: 'text', name: 'note', label: 'Note', maxLength: 20 },
    { kind: 'email', name: 'contact', label: 'Contact', required: true },
    { kind: 'number', name: 'items', label: 'Items', min: 1, max: 5, integer: true },
    { kind: 'date', name: 'deliveredOn', label: 'Delivered on' },
    {
      kind: 'select',
      name: 'channel',
      label: 'Channel',
      options: [
        { value: 'email', label: 'Email' },
        { value: 'phone', label: 'Phone' },
      ],
    },
    { kind: 'checkbox', name: 'confirmed', label: 'Confirmed', required: true },
  ],
});

const VALID_FORM = {
  note: 'Left at the door',
  contact: 'a@example.test',
  items: 2,
  deliveredOn: '2026-11-30',
  channel: 'phone',
  confirmed: true,
};

const REFUND_CARD = element('ApprovalCard', {
  title: 'Refund',
  rationale: 'Late delivery',
  action: {
    actionId: 'issueRefund',
    args: { orderId: 'ORD-1', amountMinor: 500, currency: 'USD' },
  },
});

const agent = (event: string, payload: JsonValue) => ({ event, route: 'agent' as const, payload });

const pathsOf = (result: ReturnType<typeof readInteraction>) =>
  result.ok ? [] : result.issues.map((issue) => issue.path);

describe('readInteraction', () => {
  it('accepts a form submission and keeps the values out of the message text', () => {
    const result = readInteraction(FORM, agent('submit', VALID_FORM));

    expect(result).toEqual({
      ok: true,
      content: 'The reviewer submitted a form.',
      interaction: { elementId: 'el', component: 'Form', event: 'submit', values: VALID_FORM },
      rejected: null,
    });
    if (result.ok) expect(result.content).not.toContain('Left at the door');
  });

  it('accepts empty optional fields as null', () => {
    const result = readInteraction(
      FORM,
      agent('submit', { ...VALID_FORM, note: null, items: null, deliveredOn: null, channel: null }),
    );

    expect(result.ok).toBe(true);
  });

  it.each([
    ['a missing required field', { ...VALID_FORM, contact: null }, '/payload/contact'],
    ['an unchecked required box', { ...VALID_FORM, confirmed: false }, '/payload/confirmed'],
    ['text over its length', { ...VALID_FORM, note: 'x'.repeat(21) }, '/payload/note'],
    ['a bad email', { ...VALID_FORM, contact: 'nobody' }, '/payload/contact'],
    ['a number out of range', { ...VALID_FORM, items: 9 }, '/payload/items'],
    ['a fractional integer', { ...VALID_FORM, items: 1.5 }, '/payload/items'],
    ['a bad date', { ...VALID_FORM, deliveredOn: '30/11/2026' }, '/payload/deliveredOn'],
    ['an option not offered', { ...VALID_FORM, channel: 'fax' }, '/payload/channel'],
    ['an undeclared field', { ...VALID_FORM, extra: 'x' }, '/payload'],
  ])('refuses %s', (_name, payload, path) => {
    expect(pathsOf(readInteraction(FORM, agent('submit', payload)))).toContain(path);
  });

  it('refuses an event the element does not route to the agent', () => {
    expect(pathsOf(readInteraction(REFUND_CARD, agent('approve', {})))).toEqual(['/event']);
    expect(
      pathsOf(readInteraction(REFUND_CARD, { event: 'reject', route: 'action', payload: {} })),
    ).toEqual(['/event']);
    expect(pathsOf(readInteraction(FORM, agent('explode', {})))).toEqual(['/event']);
    expect(
      pathsOf(readInteraction(element('Text', { text: 'Hello' }), agent('submit', {}))),
    ).toEqual(['/event']);
  });

  it('reads a card reject as the offer and a required reason', () => {
    const result = readInteraction(
      REFUND_CARD,
      agent('reject', { actionId: 'issueRefund', reason: '  Not eligible  ' }),
    );

    expect(result).toEqual({
      ok: true,
      content: 'The reviewer rejected the proposed action.',
      interaction: {
        elementId: 'el',
        component: 'ApprovalCard',
        event: 'reject',
        values: {
          actionId: 'issueRefund',
          args: { orderId: 'ORD-1', amountMinor: 500, currency: 'USD' },
          reason: 'Not eligible',
        },
      },
      rejected: {
        actionId: 'issueRefund',
        args: { orderId: 'ORD-1', amountMinor: 500, currency: 'USD' },
        reason: 'Not eligible',
      },
    });
    expect(
      pathsOf(readInteraction(REFUND_CARD, agent('reject', { actionId: 'issueRefund' }))),
    ).toEqual(['/payload/reason']);
    expect(
      pathsOf(
        readInteraction(REFUND_CARD, agent('reject', { actionId: 'issueRefund', reason: ' ' })),
      ),
    ).toEqual(['/payload/reason']);
    expect(
      pathsOf(readInteraction(REFUND_CARD, agent('reject', { actionId: 'addNote', reason: 'x' }))),
    ).toEqual(['/payload/actionId']);
  });

  it('accepts a draft revision, a row of a selectable table and applied filters', () => {
    const draft = element('DraftEditor', {
      title: 'Reply',
      action: { actionId: 'sendReply', args: { body: 'Hello' } },
    });
    const table = (selectable: boolean) =>
      element('DataTable', {
        datasetId: newId('dataset'),
        caption: 'Scans',
        columns: [{ key: 'at', label: 'At' }],
        selectable,
      });
    const filters = element('FilterBar', {
      label: 'Filters',
      statePath: '/filters',
      filters: [
        {
          kind: 'select',
          name: 'status',
          label: 'Status',
          options: [{ value: 'late', label: 'Late' }],
        },
        { kind: 'text', name: 'q', label: 'Search' },
      ],
    });

    expect(readInteraction(draft, agent('revise', { body: 'Shorter, please' })).ok).toBe(true);
    expect(pathsOf(readInteraction(draft, agent('revise', { body: '' })))).toEqual([
      '/payload/body',
    ]);
    expect(readInteraction(table(true), agent('rowSelect', { idx: 3 })).ok).toBe(true);
    expect(pathsOf(readInteraction(table(true), agent('rowSelect', { idx: -1 })))).toEqual([
      '/payload/idx',
    ]);
    expect(pathsOf(readInteraction(table(false), agent('rowSelect', { idx: 3 })))).toEqual([
      '/elementId',
    ]);
    expect(readInteraction(filters, agent('apply', { status: 'late', q: null })).ok).toBe(true);
    expect(pathsOf(readInteraction(filters, agent('apply', { status: 'early', q: null })))).toEqual(
      ['/payload/status'],
    );
  });

  it('refuses an interaction too large to hand to the model', () => {
    const wide = element('Form', {
      title: 'Wide',
      statePath: '/wide',
      fields: Array.from({ length: 10 }, (_v, index) => ({
        kind: 'textarea',
        name: `f${String(index)}`,
        label: 'Field',
        maxLength: 2000,
      })),
    });
    const payload = Object.fromEntries(
      Array.from({ length: 10 }, (_v, index) => [`f${String(index)}`, 'x'.repeat(2000)]),
    );

    expect(JSON.stringify(payload).length).toBeGreaterThan(MAX_INTERACTION_CHARS);
    expect(pathsOf(readInteraction(wide, agent('submit', payload)))).toEqual(['/payload']);
  });
});
