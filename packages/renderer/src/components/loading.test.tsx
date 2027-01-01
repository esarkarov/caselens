import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import {
  CLAUSE_ID,
  DATASET_ID,
  createHost,
  expectNoSeriousA11yViolations,
  pageOf,
  renderSurface,
  single,
} from '../test-utils';

const never = () => new Promise<never>(() => undefined);

const LOCKED = 'Nothing is done until the result is shown.';
const DRAFT = { title: 'Draft', action: { actionId: 'sendReply', args: { body: 'Hello.' } } };
const NOTE = {
  title: 'Draft',
  channel: 'note',
  action: { actionId: 'addNote', args: { body: 'Hello.' } },
};
const APPROVAL = {
  title: 'Refund',
  rationale: 'It was late.',
  action: { actionId: 'issueRefund', args: { orderId: 'ord_1', amountMinor: 100 } },
};
const TABLE = {
  datasetId: DATASET_ID,
  caption: 'Order items',
  pageSize: 5,
  columns: [{ key: 'sku', label: 'SKU' }],
};
const TIMELINE = {
  datasetId: DATASET_ID,
  caption: 'Shipment scans',
  timeField: 'at',
  titleField: 'status',
  pageSize: 5,
};

/** Pages come only when a test lets them, one after another. */
function heldPages() {
  const waiting: (() => void)[] = [];
  const host = createHost({
    loadDatasetPage: (datasetId, cursor, limit) =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(pageOf(datasetId, cursor, limit));
        });
      }),
  });
  const answer = async () => {
    await waitFor(() => {
      expect(waiting).not.toHaveLength(0);
    });
    await act(async () => {
      waiting.shift()?.();
      await Promise.resolve();
    });
  };
  return { host, answer };
}

describe('a command that was clicked', () => {
  it.each([
    ['ApprovalCard', APPROVAL, /^Approve/],
    ['ApprovalCard', APPROVAL, 'Reject'],
    ['DraftEditor', DRAFT, 'Send reply…'],
    ['DraftEditor', NOTE, 'Add note'],
  ] as const)(
    'of %s is locked and never says that it is working, because a question may still be open',
    async (type, props, name) => {
      const user = userEvent.setup();
      const { container, host } = renderSurface(single(type, props));
      await screen.findByText(/Refunds USD/);
      const control = screen.getByRole('button', { name });
      const words = control.textContent;
      await user.click(control);

      expect(host.dispatched).toHaveLength(1);
      expect(control).toHaveAttribute('aria-disabled', 'true');
      expect(control).toHaveAccessibleDescription(new RegExp(LOCKED));
      expect(control).toHaveTextContent(words);
      expect(control).not.toHaveAttribute('aria-busy');
      expect(container.querySelector('[class*="animate-spin"]')).toBeNull();
      expect(container).not.toHaveTextContent(/Wait for|…ing|Sending|Approving|Sent for/);
      await expectNoSeriousA11yViolations(container);
    },
  );
});

describe('the words of a draft', () => {
  it('promise a question before a reply, and none before a note', async () => {
    const reply = renderSurface(single('DraftEditor', DRAFT));
    await screen.findByText(/Refunds USD/);
    expect(screen.getByLabelText('Draft text')).toHaveAccessibleDescription(
      'Nothing is sent before you confirm it.',
    );
    expect(reply.container).not.toHaveTextContent(/approval/i);
    reply.unmount();

    const note = renderSurface(single('DraftEditor', NOTE));
    await screen.findByText(/Refunds USD/);
    expect(screen.getByLabelText('Draft text')).toHaveAccessibleDescription(
      '“Add note” runs at once, without another question.',
    );
    expect(note.container).not.toHaveTextContent(/approval/i);
  });
});

describe('a button that loads more', () => {
  const expectBusy = (control: HTMLElement) => {
    expect(control).toHaveAttribute('aria-busy', 'true');
    expect(control).toHaveAttribute('aria-disabled', 'true');
    expect(control).toHaveTextContent('Loading…');
    expect(control).toHaveFocus();
    expect(control.querySelector('svg')).toHaveClass('motion-safe:animate-spin');
  };

  it('of a table says so, keeps the focus and the rows’ room, and asks once', async () => {
    const user = userEvent.setup();
    const { host, answer } = heldPages();
    const { container } = renderSurface(single('DataTable', TABLE), { host });
    await answer();
    const next = screen.getByRole('button', { name: 'Next page' });
    await user.click(next);

    expectBusy(next);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(5);
    await user.click(next);
    expect(host.dispatched).toHaveLength(1);
    await answer();
    expect(next).not.toHaveAttribute('aria-busy');
    expect(next).toHaveTextContent('Next page');
    expect(screen.getByText('SKU-95')).toBeInTheDocument();

    const previous = screen.getByRole('button', { name: 'Previous page' });
    await user.click(previous);
    expectBusy(previous);
    expect(next).toBeInTheDocument();
  });

  it('of a timeline says so, keeps the focus and the entries, and asks once', async () => {
    const user = userEvent.setup();
    const { host, answer } = heldPages();
    renderSurface(single('Timeline', TIMELINE), { host });
    await answer();
    const more = screen.getByRole('button', { name: 'Show more events' });
    await user.click(more);

    expectBusy(more);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    await user.click(more);
    expect(host.dispatched).toHaveLength(1);
    await answer();
    expect(screen.getAllByRole('listitem')).toHaveLength(10);
    expect(more).toHaveTextContent('Show more events');
  });
});

describe('a part that is still loading', () => {
  const host = createHost({
    loadDatasetPage: never,
    resolvePolicyClause: never,
    describeAction: never,
  });

  it.each([
    ['ApprovalCard', APPROVAL, 'Loading the effect summary…'],
    ['DraftEditor', DRAFT, 'Loading the effect summary…'],
    ['PolicyCitation', { clauseId: CLAUSE_ID }, 'Loading policy clause…'],
    ['WeekdayCount', { orderDatasetId: DATASET_ID }, 'Loading the weekdays…'],
    ['DataTable', TABLE, null],
    ['Timeline', TIMELINE, 'Loading events…'],
    ['Metric', { label: 'Orders', datasetId: DATASET_ID, measure: { kind: 'count' } }, 'Loading…'],
  ] as const)('%s has its shape, hidden from a screen reader', async (type, props, words) => {
    const { container } = renderSurface(single(type, props), { host });

    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    const shape = container.querySelector('.seen-after-a-moment');
    expect(shape?.closest('[aria-hidden="true"]')).not.toBeNull();
    const bars = [...container.querySelectorAll('[class*="bg-line"]')];
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) {
      expect(bar).toHaveClass('motion-safe:animate-skeleton');
      expect(bar.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    if (words !== null) expect(screen.getByText(words)).toHaveClass('sr-only');
    await expectNoSeriousA11yViolations(container);
  });

  it('names no author before the clause is there', () => {
    const { container } = renderSurface(single('PolicyCitation', { clauseId: CLAUSE_ID }), {
      host,
    });
    const figure = within(container).getByRole('figure');
    expect(within(figure).queryByRole('group')).toBeNull();
  });

  it('keeps the reason of Approve tied to it, and does not draw a line that goes again', () => {
    renderSurface(single('ApprovalCard', APPROVAL), { host });
    expect(screen.getByRole('button', { name: 'Approve' })).toHaveAccessibleDescription(
      /The server is describing the effect\.$/,
    );
    expect(screen.getByText('The server is describing the effect.')).toHaveClass('sr-only');
  });
});
