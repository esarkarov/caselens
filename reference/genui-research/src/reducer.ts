import type { JsonValue, Surface, SurfacePatch } from './ui-schema';

export class RevMismatch extends Error {
  constructor(
    readonly expected: number,
    readonly got: number,
  ) {
    super(`rev mismatch: surface at ${expected}, patch based on ${got}`);
  }
}

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

const decode = (segment: string) => segment.replace(/~1/g, '/').replace(/~0/g, '~');

/** Immutable JSON Pointer write. Refuses prototype-polluting segments. */
export function setPointer(
  state: Record<string, JsonValue>,
  pointer: string,
  value: JsonValue,
): Record<string, JsonValue> {
  const segments = pointer.split('/').slice(1).map(decode);
  if (segments.some((s) => FORBIDDEN.has(s))) throw new Error('forbidden path segment');

  const write = (node: JsonValue | undefined, i: number): JsonValue => {
    const key = segments[i]!;
    if (i === segments.length - 1) {
      return setKey(node, key, value);
    }
    const child = isObject(node) && Object.hasOwn(node, key) ? node[key] : undefined;
    return setKey(node, key, write(child, i + 1));
  };
  const setKey = (node: JsonValue | undefined, key: string, v: JsonValue): JsonValue => {
    const base: Record<string, JsonValue> = isObject(node) ? { ...node } : {};
    Object.defineProperty(base, key, { value: v, enumerable: true, writable: true, configurable: true });
    return base;
  };
  return write(state, 0) as Record<string, JsonValue>;
}

const isObject = (v: JsonValue | undefined): v is Record<string, JsonValue> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Pure and structure-sharing: elements not touched by the patch keep their identity. */
export function applyPatch(surface: Surface, patch: SurfacePatch): Surface {
  if (patch.surfaceId !== surface.surfaceId) throw new Error('wrong surface');
  if (patch.baseRev !== surface.rev) throw new RevMismatch(surface.rev, patch.baseRev);

  let elements = surface.elements;
  let state = surface.state;
  for (const op of patch.ops) {
    switch (op.op) {
      case 'upsert':
        elements = { ...elements, [op.id]: op.element };
        break;
      case 'remove': {
        const { [op.id]: _removed, ...rest } = elements;
        elements = rest;
        break;
      }
      case 'setState':
        state = setPointer(state, op.path, op.value);
        break;
    }
  }
  return { ...surface, rev: surface.rev + 1, elements, state };
}
