import type { Element as ViewElement, Interaction, JsonObject, Surface } from '@caselens/contracts';
import { SurfaceRenderer, createSurfaceStore, type RendererHost } from '@caselens/renderer';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { unbroken } from '@/shared/ui/unbroken';

import { hasUnsentReply, passageAnchor, showPassage } from './passages';
import { readingOrder, warningIds } from './reading-order';

const text = (id: string, tone: string, visibleWhen?: ViewElement['visibleWhen']): ViewElement => ({
  id,
  type: 'Text',
  v: 1,
  props: { text: id, tone },
  ...(visibleWhen === undefined ? {} : { visibleWhen }),
});

/** Ids the model may choose: page ids, the prefix itself, the longest one allowed. */
const elements = (): ViewElement[] => [
  text('content', 'warning'),
  text('shown', 'warning', { path: '/facts/a~1b', equals: { y: [1], x: null } }),
  text('hidden', 'warning', { path: '/facts/missing', equals: true }),
  text('passage-content', 'default'),
  text('x'.repeat(64), 'warning'),
  text('muted', 'muted'),
  text('danger', 'danger'),
  text('success', 'success'),
  {
    id: 'card',
    type: 'ApprovalCard',
    v: 1,
    props: {
      title: 'Refund',
      rationale: 'Late.',
      action: { actionId: 'issueRefund', args: { orderId: 'HG-1002', amountMinor: 5700 } },
    },
  },
];

const state: JsonObject = { facts: { 'a/b': { x: null, y: [1] } } };

const surface = (): Surface => ({
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 1,
  root: 'root',
  elements: Object.fromEntries(
    [
      {
        id: 'root',
        type: 'Stack',
        v: 1,
        props: {},
        children: elements().map(({ id }) => id),
      } satisfies ViewElement,
      ...elements(),
    ]
      .reverse()
      .map((element) => [element.id, element]),
  ),
  state,
});

const host: RendererHost = {
  dispatch: () => undefined,
  loadDatasetPage: () => Promise.reject(new Error('unused')),
  resolvePolicyClause: () => Promise.resolve(null),
  describeAction: () => Promise.resolve('Refund 57.00 EUR on order HG-1002'),
  allowedLinkHosts: new Set(),
  onUnsupported: () => undefined,
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

/** The renderer exports none of this (Gate A), so the two are held together here. */
describe('passages, as the renderer draws them', () => {
  it('finds every anchor where the renderer puts it, in the same order', async () => {
    const view = surface();
    const { container } = render(<SurfaceRenderer store={createSurfaceStore(view)} host={host} />);
    await screen.findByRole('button', { name: 'Approve Refund 57.00 EUR on order HG-1002' });

    const drawn = [...container.querySelectorAll('[tabindex="-1"][id]')].map(({ id }) => id);
    expect(drawn).toHaveLength(8);
    expect(
      readingOrder(view)
        .filter((id) => id !== 'root')
        .map(passageAnchor),
    ).toEqual(drawn);
  });

  it('counts the same warnings and leads to the same first one', async () => {
    const view = surface();
    render(<SurfaceRenderer store={createSurfaceStore(view)} host={host} />);

    expect(warningIds(view)).toEqual(['content', 'shown', 'x'.repeat(64)]);
    const link = await screen.findByRole('link', { name: '3 warnings in this view.' });
    expect(link).toHaveAttribute('href', `#${passageAnchor('content')}`);
  });

  it('moves the focus to a passage by the event the renderer listens for', () => {
    render(<SurfaceRenderer store={createSurfaceStore(surface())} host={host} />);
    showPassage('content');
    expect(document.activeElement).toHaveTextContent('Warning: content');
  });

  it('holds the same tokens together, with the same text', () => {
    const words =
      'ORD-0A1B2C on 2026-11-30, ORD-2026-0012345 (LD-1). well-known 0f8e2c1a-77b1-4c39-9d5e - 12';
    const only = { ...text('only', 'default'), props: { text: words } };
    const view = { ...surface(), root: 'only', elements: { only } };
    const drawn = render(<SurfaceRenderer store={createSurfaceStore(view)} host={host} />);
    const own = render(<p>{unbroken(words)}</p>);
    const held = ({ container }: typeof own) =>
      [...container.querySelectorAll('p span')].map(({ textContent }) => textContent);

    expect(held(own)).toEqual(['ORD-0A1B2C', '2026-11-30,', 'ORD-2026-0012345', '(LD-1).']);
    expect(held(drawn)).toEqual(held(own));
    expect(own.container.textContent).toBe(words);
  });

  it('knows a reply a person has changed by the mark of the renderer', async () => {
    const user = userEvent.setup();
    const reply: ViewElement = {
      id: 'reply',
      type: 'DraftEditor',
      v: 1,
      props: { title: 'Reply', action: { actionId: 'sendReply', args: { body: 'Hello.' } } },
    };
    const view = { ...surface(), root: 'reply', elements: { reply } };
    render(<SurfaceRenderer store={createSurfaceStore(view)} host={host} />);
    expect(hasUnsentReply()).toBe(false);
    await user.type(screen.getByLabelText('Draft text'), '!');
    expect(hasUnsentReply()).toBe(true);

    const revision = (elementId: string, body: string): Interaction => ({
      surfaceId: 'case-view',
      rev: 1,
      elementId,
      event: 'revise',
      route: 'agent',
      payload: { body },
      clientEventId: globalThis.crypto.randomUUID(),
    });
    expect(hasUnsentReply(revision('reply', 'Hello.!'))).toBe(false);
    expect(hasUnsentReply(revision('reply', 'Hello.'))).toBe(true);
    expect(hasUnsentReply(revision('other', 'Hello.!'))).toBe(true);
    expect(hasUnsentReply({ ...revision('reply', ''), payload: null })).toBe(true);
  });

  it('finds nothing without a view', () => {
    expect(readingOrder(null)).toEqual([]);
    expect(warningIds(null)).toEqual([]);
  });
});
