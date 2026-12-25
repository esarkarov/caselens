import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { warningIds } from './passages';
import { createSurfaceStore } from './store';
import { DATASET_ID, renderSurface, surfaceOf, type RawElement } from './test-utils';

const text = (value: string, tone = 'default'): RawElement => ({
  type: 'Text',
  props: { text: value, tone },
});

const refund: RawElement = {
  type: 'ApprovalCard',
  props: {
    title: 'Refund shipping fee',
    rationale: 'Policy LD-1 applies.',
    action: { actionId: 'issueRefund', args: { orderId: 'ord_8f3a21', amountMinor: 4200 } },
  },
};

const reply: RawElement = {
  type: 'DraftEditor',
  props: {
    title: 'Reply to customer',
    action: { actionId: 'sendReply', args: { body: 'Hello, we refunded the shipping fee.' } },
  },
};

/** A column with the given elements, in order. */
const view = (elements: Readonly<Record<string, RawElement>>, extra = {}) =>
  surfaceOf(
    { root: { type: 'Stack', props: {}, children: Object.keys(elements) }, ...elements },
    extra,
  );

const warningsOf = (elements: Readonly<Record<string, RawElement>>, extra = {}) =>
  warningIds(createSurfaceStore(view(elements, extra)).get());

const scrolled = vi.fn();

beforeEach(() => {
  scrolled.mockClear();
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled(this.id);
  };
});

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

describe('passage anchors', () => {
  const awkward = ['content', 'a--b_', 'passage-a', 'x'.repeat(64), 'root-'];

  it('never use a bare id of the model, so none can take the place of an id of the page', () => {
    renderSurface(view(Object.fromEntries(awkward.map((id) => [id, text(`Text of ${id}`)]))));

    for (const id of awkward) {
      expect(document.getElementById(id)).toBeNull();
      expect(document.getElementById(`passage-${id}`)).toHaveTextContent(`Text of ${id}`);
    }
  });

  it('are given to every passage and to no layout, also inside a card', () => {
    const { container } = renderSurface(
      view({ card: { type: 'Card', props: {}, children: ['inner'] }, inner: text('Inner') }, {}),
    );
    const anchors = [...container.querySelectorAll('[id^="passage-"]')].map((node) => node.id);
    expect(new Set(anchors)).toEqual(new Set(['passage-inner']));
  });
});

describe('warnings', () => {
  it.each(['default', 'muted', 'success', 'danger'])('does not count tone %s', (tone) => {
    expect(warningsOf({ a: text('Warning: check this before you approve.', tone) })).toEqual([]);
  });

  it('counts a Text with tone warning, whatever it says', () => {
    expect(warningsOf({ a: text('All is well.', 'warning'), b: text('Warning!') })).toEqual(['a']);
  });

  it('does not count a warning badge or card', () => {
    expect(
      warningsOf({
        a: { type: 'Badge', props: { label: 'Warning', tone: 'warning' } },
        b: { type: 'Card', props: { title: 'Warning', tone: 'warning' } },
      }),
    ).toEqual([]);
  });

  it('follows the order of the view, not of the data, and leaves out what is hidden', () => {
    const hidden = { ...text('Hidden', 'warning'), visibleWhen: { path: '/on', equals: true } };
    const surface = (on: boolean) =>
      surfaceOf(
        {
          z: text('Last', 'warning'),
          hidden,
          a: text('First', 'warning'),
          root: { type: 'Stack', props: {}, children: ['a', 'hidden', 'z'] },
        },
        { state: { on } },
      );
    const ids = (on: boolean) => warningIds(createSurfaceStore(surface(on)).get());
    expect(ids(false)).toEqual(['a', 'z']);
    expect(ids(true)).toEqual(['a', 'hidden', 'z']);
  });
});

describe('the warning link in a card', () => {
  const warning = text('Check the holiday.', 'warning');
  const cardOf = (name: string) => screen.getByRole('region', { name });

  it.each([
    ['before', { warning, refund, reply }],
    ['after', { refund, reply, warning }],
  ])('stands above the buttons with the warning %s the action', async (_where, elements) => {
    const user = userEvent.setup();
    renderSurface(view(elements));

    for (const [name, control] of [
      ['Refund shipping fee', /^Approve/],
      ['Reply to customer', 'Send for approval'],
    ] as const) {
      const card = cardOf(name);
      const link = within(card).getByRole('link', { name: '1 warning in this view.' });
      expect(link).toHaveClass('bg-mark', 'text-markink');
      expect(link.parentElement).toHaveTextContent(
        '1 warning in this view. Read it before you decide.',
      );
      const button = within(card).getByRole('button', { name: control });
      expect(link.compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      await user.click(link);
      await waitFor(() => {
        expect(document.getElementById('passage-warning')).toHaveFocus();
      });
      expect(scrolled).toHaveBeenLastCalledWith('passage-warning');
    }
  });

  it('counts several, leads to the first, and is absent without one', async () => {
    const { store } = renderSurface(view({ refund, one: warning, two: warning }));
    const link = await screen.findByRole('link', { name: '2 warnings in this view.' });
    expect(link).toHaveAttribute('href', '#passage-one');
    expect(link.parentElement).toHaveTextContent('Read them before you decide.');

    act(() => {
      store.replace(view({ refund, note: text('Warning: only words.') }));
    });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('opens the tab that holds the warning', async () => {
    const user = userEvent.setup();
    renderSurface(
      surfaceOf({
        root: { type: 'Stack', props: {}, children: ['tabs', 'refund'] },
        tabs: {
          type: 'Tabs',
          props: { label: 'Evidence', tabs: [{ label: 'Summary' }, { label: 'Doubts' }] },
          children: ['one', 'warning'],
        },
        one: text('Summary'),
        warning,
        refund,
      }),
    );
    expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('link', { name: '1 warning in this view.' }));

    await waitFor(() => {
      expect(document.getElementById('passage-warning')).toHaveFocus();
    });
    expect(screen.getByRole('tab', { name: 'Doubts' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('the margin', () => {
  const table: RawElement = {
    type: 'DataTable',
    props: { datasetId: DATASET_ID, caption: 'Items', columns: [{ key: 'sku', label: 'SKU' }] },
  };
  const inMargin = () =>
    [...document.querySelectorAll('[data-margin]')].map((node) => node.id).sort();

  it('is for the passages at the top level of the view only', () => {
    renderSurface(
      surfaceOf({
        root: { type: 'Stack', props: {}, children: ['table', 'card', 'note'] },
        table,
        note: text('Note'),
        card: { type: 'Card', props: { title: 'Order' }, children: ['nested'] },
        nested: table,
      }),
    );
    expect(inMargin()).toEqual(['passage-note', 'passage-table']);
    expect(document.getElementById('passage-nested')?.closest('[data-margin]')).toBeNull();
  });

  it('keeps everything but the label out of the column of the label', () => {
    renderSurface(surfaceOf({ root: table }));

    const passage = screen.getByRole('group', { name: 'Record' });

    expect(passage).toHaveClass(
      '@min-[600px]/surface:in-data-margin:grid',
      '@min-[600px]/surface:in-data-margin:content-start',
      '@min-[600px]/surface:in-data-margin:*:not-first:col-start-2',
    );
  });

  it('is for a view that is one passage, and not for passages side by side', () => {
    const alone = renderSurface(surfaceOf({ root: table }));
    expect(inMargin()).toEqual(['passage-root']);
    alone.unmount();
    renderSurface(
      surfaceOf({
        root: { type: 'Stack', props: { direction: 'row' }, children: ['a', 'b'] },
        a: text('A'),
        b: text('B'),
      }),
    );
    expect(inMargin()).toEqual([]);
  });
});
