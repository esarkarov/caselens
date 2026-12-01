import { LIMITS, type Surface, type SurfaceOp, type SurfacePatch } from '@caselens/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { catalog } from './catalog';
import { applyPatch } from './reducer';
import { surfaceOf } from './test-surfaces';

const RUN = { seed: 20_261_201, numRuns: 200 } as const;
const IDS = ['root', 'a', 'b', 'c', 'd'] as const;

const elementArb = fc.oneof(
  fc.record({
    id: fc.constantFrom(...IDS),
    type: fc.constant('Stack'),
    v: fc.constant(1),
    props: fc.constant({}),
    children: fc.uniqueArray(fc.constantFrom(...IDS), { maxLength: 3 }),
  }),
  fc.record({
    id: fc.constantFrom(...IDS),
    type: fc.constant('Text'),
    v: fc.constant(1),
    props: fc.record({ text: fc.string({ minLength: 1, maxLength: 8 }) }),
  }),
);

const opArb: fc.Arbitrary<SurfaceOp> = fc.oneof(
  elementArb.map((element) => ({ op: 'upsert' as const, element })),
  fc.constantFrom(...IDS).map((id) => ({ op: 'remove' as const, id })),
  fc
    .tuple(fc.constantFrom('/f', '/f/x', '/g'), fc.integer())
    .map(([path, value]) => ({ op: 'setState' as const, path, value })),
);

const opsArb = fc.array(fc.array(opArb, { minLength: 1, maxLength: 4 }), { maxLength: 6 });

function start(): Surface {
  const result = catalog.validateSurface(surfaceOf({ root: { type: 'Stack' } }));
  if (!result.ok) throw new Error('fixture');
  return result.value;
}

function run(initial: Surface, batches: readonly SurfaceOp[][]): Surface[] {
  const states: Surface[] = [];
  let current = initial;
  for (const ops of batches) {
    const patch: SurfacePatch = { surfaceId: current.surfaceId, baseRev: current.rev, ops };
    current = applyPatch(current, patch);
    states.push(current);
  }
  return states;
}

function graphIsSound(surface: Surface): boolean {
  const entries = Object.entries(surface.elements);
  if (entries.length > LIMITS.maxElements) return false;
  if (entries.some(([key, element]) => key !== element.id)) return false;
  if (!Object.hasOwn(surface.elements, surface.root)) return false;
  const visited = new Set<string>();
  const queue: [string, number][] = [[surface.root, 0]];
  while (queue.length > 0) {
    const [id, depth] = queue.shift() as [string, number];
    if (visited.has(id) || depth > LIMITS.maxDepth) return false;
    visited.add(id);
    for (const child of surface.elements[id]?.children ?? []) {
      if (!Object.hasOwn(surface.elements, child)) return false;
      queue.push([child, depth + 1]);
    }
  }
  return visited.size === entries.length;
}

const surfaceLikeArb = fc.record(
  {
    schemaVersion: fc.oneof(fc.constant(1), fc.jsonValue()),
    catalogVersion: fc.oneof(fc.constant(catalog.version), fc.string()),
    surfaceId: fc.oneof(fc.constant('s1'), fc.string()),
    rev: fc.oneof(fc.nat(), fc.jsonValue()),
    root: fc.constantFrom('root', 'constructor', '__proto__'),
    elements: fc.dictionary(
      fc.constantFrom(...IDS, 'constructor', '__proto__'),
      fc.oneof(elementArb, fc.jsonValue()),
    ),
    state: fc.jsonValue(),
  },
  { requiredKeys: [] },
);

describe('property tests (fixed seed)', () => {
  it('validateSurface never throws on arbitrary JSON', () => {
    fc.assert(
      fc.property(fc.oneof(fc.jsonValue(), surfaceLikeArb), (input) => {
        const result = catalog.validateSurface(input);
        expect(typeof result.ok).toBe('boolean');
      }),
      RUN,
    );
  });

  it('applying the same patch sequence twice from the same snapshot gives the same result', () => {
    fc.assert(
      fc.property(opsArb, (batches) => {
        const initial = start();
        const frozen = structuredClone(initial);
        expect(run(initial, batches)).toEqual(run(initial, batches));
        expect(initial).toEqual(frozen);
      }),
      RUN,
    );
  });

  it('a patch sequence never yields an invalid graph without it being reported', () => {
    fc.assert(
      fc.property(opsArb, (batches) => {
        for (const surface of run(start(), batches)) {
          if (!graphIsSound(surface)) expect(catalog.validateSurface(surface).ok).toBe(false);
        }
      }),
      RUN,
    );
  });
});
