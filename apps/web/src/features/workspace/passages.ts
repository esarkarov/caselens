import { decodePointer, type Element, type JsonValue, type Surface } from '@caselens/contracts';

import { canonicalJson } from '@/entities/session/rules';

/**
 * The renderer's own rules for passages (`packages/renderer/src/passages.ts`), which it does not
 * export. `passages.test.tsx` renders a view and holds the two together.
 */
export const passageAnchor = (elementId: string): string => `passage-${elementId}`;

const SHOW_PASSAGE = 'caselens:show-passage';

/** Brings a passage of the case view into view and gives it the focus; its tab is opened first. */
export function showPassage(elementId: string): void {
  document
    .getElementById(passageAnchor(elementId))
    ?.dispatchEvent(new Event(SHOW_PASSAGE, { bubbles: true }));
}

/** Whether a person has changed a reply draft; the renderer marks the field and keeps its text. */
export const hasUnsentReply = (): boolean => document.querySelector('[data-unsent-reply]') !== null;

function stateAt(state: Surface['state'], pointer: string): JsonValue | undefined {
  let node: JsonValue | undefined = state;
  for (const key of decodePointer(pointer)) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return undefined;
    if (!Object.hasOwn(node, key)) return undefined;
    node = node[key];
  }
  return node;
}

function isShown({ visibleWhen }: Element, state: Surface['state']): boolean {
  if (visibleWhen === undefined) return true;
  const value = stateAt(state, visibleWhen.path);
  return value !== undefined && canonicalJson(value) === canonicalJson(visibleWhen.equals);
}

/** The ids of everything the view shows, from top to bottom, whatever the order in the document. */
export function readingOrder(surface: Surface | null): string[] {
  if (surface === null) return [];
  const found = new Set<string>();
  const walk = (id: string): void => {
    const element = Object.hasOwn(surface.elements, id) ? surface.elements[id] : undefined;
    if (element === undefined || found.has(id) || !isShown(element, surface.state)) return;
    found.add(id);
    element.children?.forEach(walk);
  };
  walk(surface.root);
  return [...found];
}

/** A warning is a `Text` with tone `warning`. The words of a passage never make it one. */
export const warningIds = (surface: Surface | null): string[] =>
  readingOrder(surface).filter((id) => {
    const element = surface?.elements[id];
    return element?.type === 'Text' && element.props['tone'] === 'warning';
  });
