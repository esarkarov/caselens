import type { Element, JsonObject, Surface } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { readingOrder, warningIds } from './reading-order';

const text = (id: string, patch: Partial<Element> = {}): Element => ({
  id,
  type: 'Text',
  v: 1,
  props: { text: id, tone: 'warning' },
  ...patch,
});
const stack = (id: string, children: string[], patch: Partial<Element> = {}): Element => ({
  id,
  type: 'Stack',
  v: 1,
  props: {},
  children,
  ...patch,
});

const view = (elements: readonly Element[], state: JsonObject = {}): Surface => ({
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 1,
  root: 'root',
  elements: Object.fromEntries(elements.map((element) => [element.id, element])),
  state,
});

describe('readingOrder', () => {
  it('follows the tree, not the order in the document', () => {
    const surface = view([
      text('last'),
      text('inner'),
      stack('box', ['inner']),
      stack('root', ['box', 'last']),
    ]);

    expect(readingOrder(surface)).toEqual(['root', 'box', 'inner', 'last']);
  });

  it('leaves out what no element shows, and names a repeated one once', () => {
    const surface = view([
      stack('root', ['one', 'missing', 'toString', 'one', 'root']),
      text('one'),
      text('orphan'),
    ]);

    expect(readingOrder(surface)).toEqual(['root', 'one']);
  });

  it('leaves out a hidden element with everything in it', () => {
    const hidden = { visibleWhen: { path: '/open', equals: true } };
    const elements = [stack('root', ['box']), stack('box', ['inner'], hidden), text('inner')];

    expect(readingOrder(view(elements, { open: false }))).toEqual(['root']);
    expect(readingOrder(view(elements, { open: true }))).toEqual(['root', 'box', 'inner']);
  });

  it.each<[string, JsonObject]>([
    ['is missing', {}],
    ['lies in a list', { facts: [{ late: true }] }],
    ['lies in a text', { facts: 'late' }],
    ['is inherited', { facts: {} }],
  ])('hides an element whose value %s', (where, state) => {
    const path = where === 'is inherited' ? '/facts/constructor' : '/facts/late';
    const elements = [stack('root', ['one']), text('one', { visibleWhen: { path, equals: true } })];

    expect(readingOrder(view(elements, state))).toEqual(['root']);
  });

  it('is empty without a view', () => {
    expect(readingOrder(null)).toEqual([]);
  });
});

describe('warningIds', () => {
  it('counts only texts with the tone, in reading order', () => {
    const surface = view([
      text('second'),
      text('plain', { props: { text: 'Warning: late', tone: 'default' } }),
      text('first'),
      stack('root', ['first', 'plain', 'second', 'button']),
      { id: 'button', type: 'Badge', v: 1, props: { tone: 'warning' } },
    ]);

    expect(warningIds(surface)).toEqual(['first', 'second']);
    expect(warningIds(null)).toEqual([]);
  });
});
