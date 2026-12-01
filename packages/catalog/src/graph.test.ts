import { ElementId, LIMITS, type Surface } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { catalog } from './catalog';
import { checkGraph, getElement } from './graph';
import { surfaceOf } from './test-surfaces';

const stack = (children?: string[]) => (children ? { type: 'Stack', children } : { type: 'Stack' });

const codes = (input: unknown) => {
  const result = catalog.validateSurface(input);
  return result.ok ? [] : result.issues.map((issue) => issue.code);
};

function chain(length: number) {
  const elements: Record<string, ReturnType<typeof stack>> = {};
  for (let i = 0; i < length; i++) {
    elements[i === 0 ? 'root' : `n${String(i)}`] = stack(
      i + 1 < length ? [`n${String(i + 1)}`] : [],
    );
  }
  return surfaceOf(elements);
}

describe('graph rules', () => {
  it('allows depth 8 and rejects depth 9', () => {
    expect(catalog.validateSurface(chain(LIMITS.maxDepth + 1)).ok).toBe(true);
    expect(codes(chain(LIMITS.maxDepth + 2))).toContain('too_deep');
  });

  it('rejects cycles, orphans and shared children', () => {
    expect(codes(surfaceOf({ root: stack(['a']), a: stack(['root']) }))).toContain('cycle');
    expect(codes(surfaceOf({ root: stack(), lost: stack() }))).toContain('orphan');
    expect(
      codes(surfaceOf({ root: stack(['a', 'b']), a: stack(['c']), b: stack(['c']), c: stack() })),
    ).toContain('multiple_parents');
  });

  it('rejects a missing root and an element whose id differs from its key', () => {
    expect(codes(surfaceOf({ other: stack() }))).toContain('missing_root');
    const mismatched = surfaceOf({ root: stack(['a']), a: stack() });
    mismatched.elements = { ...(mismatched.elements as object), a: { id: 'b', type: 'Stack' } };
    expect(codes(mismatched)).toContain('id_mismatch');
  });

  it(`rejects more than ${String(LIMITS.maxElements)} elements`, () => {
    const elements: Record<string, ReturnType<typeof stack>> = { root: stack([]) };
    for (let i = 0; i < LIMITS.maxElements; i++) elements[`e${String(i)}`] = stack();
    expect(codes(surfaceOf(elements))).toEqual(['too_many_elements']);
  });

  it('tolerates a referenced-but-missing child only when asked (streaming)', () => {
    const partial = surfaceOf({ root: stack(['later']) });
    expect(codes(partial)).toContain('missing_child');
    expect(catalog.validateSurface(partial, { allowMissingChildren: true }).ok).toBe(true);
  });
});

describe('inherited property names', () => {
  it('cannot masquerade as elements', () => {
    expect(ElementId.safeParse('constructor').success).toBe(false);
    expect(ElementId.safeParse('__proto__').success).toBe(false);
    expect(catalog.validateSurface(surfaceOf({ root: stack(['constructor']) })).ok).toBe(false);

    const surface = { root: 'root', elements: { root: { id: 'root', type: 'Stack' } } };
    expect(getElement(surface as unknown as Surface, 'constructor')).toBeUndefined();
    expect(getElement(surface as unknown as Surface, 'toString')).toBeUndefined();
    expect(
      checkGraph({ ...(surface as unknown as Surface), root: 'hasOwnProperty' }).map(
        (issue) => issue.code,
      ),
    ).toContain('missing_root');
  });
});
