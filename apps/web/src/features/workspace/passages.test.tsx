import type { Element as ViewElement, JsonObject, Surface } from '@caselens/contracts';
import { SurfaceRenderer, createSurfaceStore, type RendererHost } from '@caselens/renderer';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { passageAnchor, readingOrder, showPassage, warningIds } from './passages';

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
    await screen.findByText('Refund 57.00 EUR on order HG-1002');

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

  it('finds nothing without a view', () => {
    expect(readingOrder(null)).toEqual([]);
    expect(warningIds(null)).toEqual([]);
  });
});
