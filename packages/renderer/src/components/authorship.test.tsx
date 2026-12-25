import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import {
  CLAUSE_ID,
  DATASET_ID,
  MISSING_CLAUSE_ID,
  expectNoSeriousA11yViolations,
  renderSurface,
  single,
  surfaceOf,
} from '../test-utils';

const LABELS = [
  'Record',
  'Policy',
  "Agent's reading, not policy",
  'Proposed by the agent',
  'Drafted by the agent',
] as const;

const SOLID = ['border-l-3', 'border-solid', 'border-ink2'];
const DOUBLE = ['border-l-[5px]', 'border-double', 'border-ink2'];
const DOTTED = ['border-l-3', 'border-dotted', 'border-ink2'];

const tableProps = {
  datasetId: DATASET_ID,
  caption: 'Order items',
  pageSize: 5,
  columns: [{ key: 'sku', label: 'SKU' }],
};

const timelineProps = {
  datasetId: DATASET_ID,
  caption: 'Shipment scans',
  timeField: 'at',
  titleField: 'status',
  pageSize: 5,
};

const draft = (actionId: 'sendReply' | 'addNote') =>
  single('DraftEditor', {
    title: 'Reply to customer',
    action: { actionId, args: { body: 'Hello, we refunded the shipping fee.' } },
  });

const labelElements = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-author-label]'),
];

function expectNoLabel(): void {
  expect(labelElements()).toEqual([]);
  for (const label of LABELS) expect(screen.queryByText(label)).not.toBeInTheDocument();
  expect(screen.queryByRole('group')).not.toBeInTheDocument();
}

/**
 * The group a label names, after checking the label is visible text placed before the passage.
 * The label is the first of the elements that name the group.
 */
function passageOf(name: string | RegExp): HTMLElement {
  const group = screen.getByRole('group', { name });
  const labelId = group.getAttribute('aria-labelledby')?.split(' ')[0];
  expect(labelId).toBeDefined();
  const label = document.getElementById(labelId ?? '');
  expect(label).not.toBeNull();
  expect(label?.tagName).toBe('P');
  expect(group.firstElementChild).toBe(label);
  return group;
}

describe('author labels', () => {
  it('labels a dataset-backed table as Record with a solid line', async () => {
    const { container } = renderSurface(single('DataTable', tableProps));
    const group = passageOf('Record');
    expect(group).toHaveClass(...SOLID);
    expect(within(group).getByRole('region', { name: 'Order items' })).toBeInTheDocument();
    expect(await within(group).findByText('SKU-100')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Record' })).not.toBeInTheDocument();
    await expectNoSeriousA11yViolations(container);
  });

  it('labels a dataset-backed timeline as Record', async () => {
    const { container } = renderSurface(single('Timeline', timelineProps));
    const group = passageOf('Record');
    expect(group).toHaveClass(...SOLID);
    expect(within(group).getByRole('heading', { name: 'Shipment scans' })).toBeInTheDocument();
    await expectNoSeriousA11yViolations(container);
  });

  it('labels the resolved clause as Policy, names it with its clause id, and labels the note as the agent reading', async () => {
    const { container } = renderSurface(
      single('PolicyCitation', { clauseId: CLAUSE_ID, note: 'Six days late.' }),
    );
    expect(await screen.findByText('Late delivery refunds')).toBeInTheDocument();

    const policy = passageOf('Policy LD-1');
    expect(policy).toHaveClass(...DOUBLE);
    const [label] = labelElements();
    expect(label).toHaveTextContent(/^Policy$/);
    const clauseKey = within(policy).getByText('LD-1');
    expect(label).not.toContainElement(clauseKey);
    expect(clauseKey.parentElement).toHaveTextContent('LD-1 Late delivery refunds');
    expect(clauseKey).toHaveClass('font-mono', 'font-medium');
    expect(within(policy).getByText(/more than 5 business days late/)).toBeInTheDocument();
    expect(within(policy).queryByText('Six days late.')).not.toBeInTheDocument();

    const reading = passageOf("Agent's reading, not policy");
    expect(reading).toHaveClass(...DOTTED);
    expect(reading.tagName).toBe('FIGCAPTION');
    expect(within(reading).getByText('Six days late.')).toBeInTheDocument();
    expect(within(reading).getByText('How it applies:')).toBeInTheDocument();
    expect(within(reading).queryByText(/^Policy/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('group', { name: /^Policy/ })).toHaveLength(1);
    await expectNoSeriousA11yViolations(container);
  });

  it('gives no Policy label while the clause loads or when it is not found', async () => {
    renderSurface(single('PolicyCitation', { clauseId: MISSING_CLAUSE_ID }));
    expect(screen.queryByRole('group', { name: /^Policy/ })).not.toBeInTheDocument();
    expect(await screen.findByText(/Policy clause not found/)).toBeInTheDocument();
    expectNoLabel();
  });

  it('labels an approval card as proposed by the agent', async () => {
    const { container } = renderSurface(
      single('ApprovalCard', {
        title: 'Refund shipping fee',
        rationale: 'Policy LD-1 applies.',
        action: { actionId: 'issueRefund', args: { orderId: 'ord_8f3a21', amountMinor: 4200 } },
      }),
    );
    const group = passageOf('Proposed by the agent');
    expect(group).toHaveClass(...DOTTED);
    expect(within(group).getByRole('heading', { name: 'Refund shipping fee' })).toBeInTheDocument();
    expect(await screen.findByText(/Refunds USD 42.00/)).toBeInTheDocument();
    await expectNoSeriousA11yViolations(container);
  });

  it('labels a reply draft as drafted by the agent until a person edits it', async () => {
    const user = userEvent.setup();
    const { container } = renderSurface(draft('sendReply'));
    const group = passageOf('Drafted by the agent');
    expect(group).toHaveClass(...DOTTED);
    const editor = within(group).getByLabelText('Draft text');
    await expectNoSeriousA11yViolations(container);

    await user.click(editor);
    await user.keyboard(' Sorry!');
    const withdrawn = screen.getByText('Drafted by the agent');
    expect(withdrawn).toHaveClass('invisible');
    expect(withdrawn).toHaveAttribute('aria-hidden', 'true');
    expect(group).not.toHaveAttribute('role');
    expect(group).not.toHaveAttribute('aria-labelledby');
    expect(group).toHaveClass('border-transparent');
    expect(screen.queryByRole('group', { name: 'Drafted by the agent' })).not.toBeInTheDocument();
    expect(editor).toHaveFocus();

    await user.keyboard('{Backspace>7/}');
    expect(passageOf('Drafted by the agent')).toBeInTheDocument();
  });

  it('gives an internal note draft no label', () => {
    renderSurface(draft('addNote'));
    expectNoLabel();
  });

  it('labels a passage nested in a card once, by its own label', async () => {
    renderSurface(
      surfaceOf({
        root: { type: 'Card', props: { title: 'Order', tone: 'info' }, children: ['table'] },
        table: { type: 'DataTable', props: tableProps },
      }),
    );
    const card = screen.getByRole('region', { name: 'Order' });
    expect(within(card).getAllByText('Record')).toHaveLength(1);
    expect(labelElements().map((element) => element.textContent)).toEqual(['Record']);
    expect(await within(passageOf('Record')).findByText('SKU-100')).toBeInTheDocument();
  });

  it.each([
    [
      'Metric',
      {
        label: 'Prior orders',
        datasetId: DATASET_ID,
        measure: { kind: 'count' },
        hint: 'Last 12 months',
      },
      'Last 12 months',
    ],
    [
      'KeyValueList',
      { title: 'Facts', items: [{ label: 'Order', value: { kind: 'text', text: 'ord_1' } }] },
      'ord_1',
    ],
    ['Text', { text: 'Refund exceeds your limit.', tone: 'warning' }, 'Refund exceeds your limit.'],
    ['Heading', { text: 'Order 8f3a21', level: 2 }, 'Order 8f3a21'],
    ['Badge', { label: 'Late', tone: 'warning' }, 'Late'],
    [
      'Form',
      {
        title: 'Missing facts',
        statePath: '/forms/missing',
        fields: [{ kind: 'text', name: 'note', label: 'Note' }],
        submitLabel: 'Send',
      },
      'Missing facts',
    ],
  ])('gives %s no label: it holds model-typed values', async (type, props, shown) => {
    const { host } = renderSurface(single(type, props));
    expect(await screen.findByText(shown, { exact: false })).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });
    expect(host.unsupported).toEqual([]);
    expectNoLabel();
  });
});
