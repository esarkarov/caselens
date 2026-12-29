import { getElement, readPointer } from '@caselens/catalog';
import type { Element, JsonValue, Surface } from '@caselens/contracts';

/**
 * Element ids come from the model. They are safe characters and unique in a view, but one may equal
 * an id of the page around it, so an anchor never is the bare id. The web app builds the same
 * anchor in `features/workspace/utils/passages.ts`.
 */
export const passageAnchor = (elementId: string): string => `passage-${elementId}`;

/** Sent to a passage, by a card or by the host: it is brought into view and takes the focus. */
export const SHOW_PASSAGE = 'caselens:show-passage';

export function showPassage(elementId: string): void {
  document
    .getElementById(passageAnchor(elementId))
    ?.dispatchEvent(new Event(SHOW_PASSAGE, { bubbles: true }));
}

export function jsonEqual(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => jsonEqual(item, b[index]))
    );
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && jsonEqual(a[key], b[key]))
  );
}

/** The one passage that may use the marker: the component type and its tone say so, never words. */
const isWarning = (element: Element): boolean =>
  element.type === 'Text' && element.props['tone'] === 'warning';

/** The ids of the warnings a person can reach in the view, in reading order. */
export function warningIds(surface: Surface | null): string[] {
  if (surface === null) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string): void => {
    const element = getElement(surface, id);
    if (element === undefined || seen.has(id)) return;
    seen.add(id);
    const { visibleWhen } = element;
    if (
      visibleWhen !== undefined &&
      !jsonEqual(readPointer(surface.state, visibleWhen.path), visibleWhen.equals)
    ) {
      return;
    }
    if (isWarning(element)) found.push(id);
    element.children?.forEach(walk);
  };
  walk(surface.root);
  return found;
}
