import { applyPatch, setPointer, type ValidationIssue } from '@caselens/catalog';
import { Surface, SurfacePatch, type JsonValue } from '@caselens/contracts';

export class SurfaceValidationError extends Error {
  override readonly name = 'SurfaceValidationError';

  constructor(readonly issues: readonly ValidationIssue[]) {
    super(`Invalid surface data: ${issues.map((issue) => issue.message).join('; ')}`);
  }
}

export interface SurfaceStore {
  readonly get: () => Surface | null;
  readonly subscribe: (listener: () => void) => () => void;
  readonly replace: (input: unknown) => Surface;
  readonly apply: (input: unknown) => Surface;
  readonly setState: (pointer: string, value: JsonValue) => void;
}

interface Schema<T> {
  safeParse(input: unknown):
    | { success: true; data: T }
    | {
        success: false;
        error: { issues: readonly { path: PropertyKey[]; code: string; message: string }[] };
      };
}

function parse<T>(schema: Schema<T>, input: unknown): T {
  let result: ReturnType<Schema<T>['safeParse']>;
  try {
    result = schema.safeParse(input);
  } catch {
    throw new SurfaceValidationError([
      { path: '', code: 'too_deep_json', message: 'Input nests too deeply' },
    ]);
  }
  if (result.success) return result.data;
  throw new SurfaceValidationError(
    result.error.issues.slice(0, 20).map((issue) => ({
      path: issue.path.map((segment) => `/${String(segment)}`).join(''),
      code: issue.code,
      message: issue.message,
    })),
  );
}

export function createSurfaceStore(initial: unknown = null): SurfaceStore {
  let current: Surface | null = initial === null ? null : parse(Surface, initial);
  const listeners = new Set<() => void>();

  const set = (next: Surface): Surface => {
    current = next;
    for (const listener of [...listeners]) listener();
    return next;
  };

  return {
    get: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    replace: (input) => set(parse(Surface, input)),
    apply: (input) => {
      if (current === null) throw new Error('No surface to patch');
      return set(applyPatch(current, parse(SurfacePatch, input)));
    },
    setState: (pointer, value) => {
      if (current === null) return;
      set({ ...current, state: setPointer(current.state, pointer, value) });
    },
  };
}
