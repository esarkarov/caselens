import {
  FORBIDDEN_KEYS,
  RESERVED_ELEMENT_IDS,
  decodePointer,
  type BoundedJsonObject,
  type Element,
  type JsonValue,
  type Surface,
  type SurfacePatch,
} from '@caselens/contracts';

export class RevMismatchError extends Error {
  override readonly name = 'RevMismatchError';

  constructor(
    readonly expected: number,
    readonly got: number,
  ) {
    super(`rev mismatch: surface at ${String(expected)}, patch based on ${String(got)}`);
  }
}

export class PatchError extends Error {
  override readonly name = 'PatchError';
}

type JsonObject = Record<string, JsonValue>;

const isObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function withKey<T>(base: Readonly<Record<string, T>>, key: string, value: T): Record<string, T> {
  const next: Record<string, T> = { ...base };
  Object.defineProperty(next, key, { value, enumerable: true, writable: true, configurable: true });
  return next;
}

export function readPointer(
  state: Readonly<JsonObject> | undefined,
  pointer: string,
): JsonValue | undefined {
  let node: JsonValue | undefined = state;
  for (const key of decodePointer(pointer)) {
    if (!isObject(node) || !Object.hasOwn(node, key)) return undefined;
    node = node[key];
  }
  return node;
}

export function setPointer(
  state: Readonly<BoundedJsonObject>,
  pointer: string,
  value: JsonValue,
): BoundedJsonObject {
  const segments = decodePointer(pointer);
  if (segments.length === 0 || segments.some((segment) => FORBIDDEN_KEYS.has(segment))) {
    throw new PatchError(`forbidden state path: ${pointer}`);
  }

  const write = (node: JsonValue | undefined, index: number): JsonObject => {
    const key = segments[index] as string;
    const base = isObject(node) ? node : {};
    if (index === segments.length - 1) return withKey(base, key, value);
    const child = Object.hasOwn(base, key) ? base[key] : undefined;
    return withKey(base, key, write(child, index + 1));
  };
  return write(state, 0);
}

export function applyPatch(surface: Surface, patch: SurfacePatch): Surface {
  if (patch.surfaceId !== surface.surfaceId) {
    throw new PatchError(`patch targets ${patch.surfaceId}, not ${surface.surfaceId}`);
  }
  if (patch.baseRev !== surface.rev) throw new RevMismatchError(surface.rev, patch.baseRev);

  let elements: Readonly<Record<string, Element>> = surface.elements;
  let state = surface.state;
  for (const op of patch.ops) {
    switch (op.op) {
      case 'upsert': {
        const id = op.element.id;
        if (FORBIDDEN_KEYS.has(id) || RESERVED_ELEMENT_IDS.has(id)) {
          throw new PatchError(`reserved element id: ${id}`);
        }
        elements = withKey(elements, id, op.element);
        break;
      }
      case 'remove': {
        if (Object.hasOwn(elements, op.id)) {
          const next = { ...elements };
          Reflect.deleteProperty(next, op.id);
          elements = next;
        }
        break;
      }
      case 'setState':
        state = setPointer(state, op.path, op.value);
        break;
    }
  }
  return { ...surface, rev: surface.rev + 1, elements, state };
}
