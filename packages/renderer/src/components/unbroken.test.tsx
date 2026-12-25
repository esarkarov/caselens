import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createHost, renderSurface, surfaceOf } from '../test-utils';
import { unbroken } from './unbroken';

const heldIn = (container: Element): string[] =>
  [...container.querySelectorAll('[class*="whitespace-nowrap"]')].map(
    ({ textContent }) => textContent,
  );

describe('unbroken', () => {
  it.each([
    ['an order number', 'Refund order ORD-0A1B2C today', ['ORD-0A1B2C']],
    ['a date', 'Promised for 2026-11-30, late', ['2026-11-30,']],
    ['several', 'ORD-1 and\nLD-2 (2026-11-30).', ['ORD-1', 'LD-2', '(2026-11-30).']],
    ['a token of 20 characters', 'See (ORD-2026-00123456). now', ['(ORD-2026-00123456).']],
  ])('holds %s together and leaves the text as it is', (_what, text, held) => {
    const { container } = render(<p>{unbroken(text)}</p>);
    expect(heldIn(container)).toEqual(held);
    expect(container.textContent).toBe(text);
  });

  it.each([
    ['a long token', 'See 0f8e2c1a-77b1-4c39-9d5e-2b6a1c3d4e5f now'],
    ['a token of 21 characters', 'See (ORD-2026-001234567). now'],
    ['hyphenated words', 'A well-known third-party carrier'],
    ['a number without a hyphen', 'Refund 6.00 USD on 30 November'],
    ['a hyphen between spaces', 'Order 12 - refund'],
    ['nothing', ''],
  ])('leaves %s alone', (_what, text) => {
    const { container } = render(<p>{unbroken(text)}</p>);
    expect(container.querySelector('p')?.children).toHaveLength(0);
    expect(container.textContent).toBe(text);
  });

  it('holds a longer token only where the view has room, so that nothing overflows', () => {
    const { container } = render(<p>{unbroken('ORD-0A1B2C ORD-2026-0012345')}</p>);
    const [short, longer] = container.querySelectorAll('span');
    expect(short).toHaveClass('whitespace-nowrap');
    expect(longer).toHaveClass('@min-[440px]/surface:whitespace-nowrap');
  });

  it('covers headings, text, facts, tables and the effect of an action', async () => {
    const id = 'ORD-0A1B2C';
    const { container } = renderSurface(
      surfaceOf({
        root: {
          type: 'Stack',
          props: {},
          children: ['heading', 'text', 'warning', 'facts', 'table', 'card', 'badge'],
        },
        heading: { type: 'Heading', props: { text: `Heading ${id}` } },
        text: { type: 'Text', props: { text: `Text ${id}` } },
        warning: { type: 'Text', props: { text: `Look ${id}`, tone: 'warning' } },
        facts: {
          type: 'KeyValueList',
          props: { items: [{ label: 'Order', value: { kind: 'text', text: id } }] },
        },
        table: {
          type: 'DataTable',
          props: {
            datasetId: `ds_${'a'.repeat(32)}`,
            caption: `Items of ${id}`,
            columns: [{ key: 'sku', label: 'SKU', kind: 'text' }],
          },
        },
        card: {
          type: 'ApprovalCard',
          props: {
            title: `Refund ${id}`,
            rationale: `${id} was late.`,
            action: { actionId: 'issueRefund', args: { orderId: 'ord_8f3a21', amountMinor: 4200 } },
          },
        },
        badge: { type: 'Badge', props: { label: id } },
      }),
      { host: createHost({ describeAction: () => Promise.resolve(`Refund on order ${id}`) }) },
    );
    expect(
      await screen.findByRole('button', { name: `Approve Refund on order ${id}` }),
    ).toBeVisible();
    expect(await screen.findByText('SKU-100')).toHaveClass('whitespace-nowrap');
    expect(heldIn(container).filter((text) => text === id)).toHaveLength(9);
  });
});
