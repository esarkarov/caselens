import { decodePointer, type Element, type JsonValue, type Surface } from '@caselens/contracts';

import { canonicalJson } from '@/entities/session/rules';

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

/**
 * The cards a person may have to decide, before the server said so. Only for the room they need:
 * what can be decided comes from the server.
 */
export const proposalIds = (surface: Surface | null): string[] =>
  readingOrder(surface).filter((id) => {
    const type = surface?.elements[id]?.type;
    return type === 'ApprovalCard' || type === 'DraftEditor';
  });

/** A warning is a `Text` with tone `warning`. The words of a passage never make it one. */
export const warningIds = (surface: Surface | null): string[] =>
  readingOrder(surface).filter((id) => {
    const element = surface?.elements[id];
    return element?.type === 'Text' && element.props['tone'] === 'warning';
  });
