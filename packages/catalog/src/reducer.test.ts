import { SurfacePatch, type Surface } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { catalog } from './catalog';
import { PatchError, RevMismatchError, applyPatch, readPointer, setPointer } from './reducer';
import { surfaceOf } from './test-surfaces';

function validSurface(): Surface {
  const result = catalog.validateSurface(
    surfaceOf({
      root: { type: 'Stack', children: ['t1', 't2'] },
      t1: { type: 'Text', props: { text: 'one' } },
      t2: { type: 'Text', props: { text: 'two' } },
    }),
  );
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const text = (id: string, value: string) => ({
  id,
  type: 'Text',
  v: 1,
  props: { text: value, tone: 'muted', size: 'md' },
});

describe('applyPatch', () => {
  it('bumps rev and shares untouched elements', () => {
    const s0 = validSurface();
    const s1 = applyPatch(s0, {
      surfaceId: 's1',
      baseRev: 0,
      ops: [{ op: 'upsert', element: text('t1', 'hi') }],
    });
    expect(s1.rev).toBe(1);
    expect(s1.elements.t2).toBe(s0.elements.t2);
    expect(s1.elements.t1).not.toBe(s0.elements.t1);
    expect(s0.elements.t1?.props.text).toBe('one');
  });

  it('refuses a stale rev and another surface', () => {
    const s1 = applyPatch(validSurface(), {
      surfaceId: 's1',
      baseRev: 0,
      ops: [{ op: 'remove', id: 't2' }],
    });
    expect(s1.elements.t2).toBeUndefined();
    expect(() =>
      applyPatch(s1, { surfaceId: 's1', baseRev: 0, ops: [{ op: 'remove', id: 't1' }] }),
    ).toThrow(RevMismatchError);
    expect(() =>
      applyPatch(s1, { surfaceId: 'other', baseRev: 1, ops: [{ op: 'remove', id: 't1' }] }),
    ).toThrow(PatchError);
  });

  it('writes state by JSON Pointer without mutating the previous state', () => {
    const s0 = validSurface();
    const s1 = applyPatch(s0, {
      surfaceId: 's1',
      baseRev: 0,
      ops: [
        { op: 'setState', path: '/filters/status', value: 'open' },
        { op: 'setState', path: '/filters/a~1b', value: 1 },
      ],
    });
    expect(s1.state).toEqual({ filters: { status: 'open', 'a/b': 1 } });
    expect(s0.state).toEqual({});
    expect(readPointer(s1.state, '/filters/status')).toBe('open');
    expect(readPointer(s1.state, '/filters/constructor')).toBeUndefined();
  });

  it('refuses prototype-polluting state paths and keeps Object.prototype clean', () => {
    const s0 = validSurface();
    const polluting = {
      surfaceId: 's1',
      baseRev: 0,
      ops: [{ op: 'setState', path: '/__proto__/polluted', value: 'yes' }],
    };
    expect(SurfacePatch.safeParse(polluting).success).toBe(false);
    expect(catalog.validatePatch(polluting).ok).toBe(false);
    expect(() => applyPatch(s0, polluting as SurfacePatch)).toThrow(PatchError);
    expect(() => setPointer({}, '/a/constructor/prototype', 1)).toThrow(PatchError);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
  });

  it('refuses reserved element ids in upserts', () => {
    const patch = {
      surfaceId: 's1',
      baseRev: 0,
      ops: [{ op: 'upsert', element: text('constructor', 'x') }],
    };
    expect(catalog.validatePatch(patch).ok).toBe(false);
    expect(() => applyPatch(validSurface(), patch as SurfacePatch)).toThrow(PatchError);
  });
});

describe('validatePatch', () => {
  it('validates upserted props and applies defaults', () => {
    const ok = catalog.validatePatch({
      surfaceId: 's1',
      baseRev: 0,
      ops: [{ op: 'upsert', element: { id: 'b', type: 'Badge', props: { label: 'Late' } } }],
    });
    expect(ok.ok && ok.value.ops[0]).toMatchObject({
      element: { v: 1, props: { tone: 'neutral' } },
    });

    const bad = catalog.validatePatch({
      surfaceId: 's1',
      baseRev: 0,
      ops: [
        { op: 'upsert', element: { id: 'b', type: 'Badge', props: { label: 'x', style: 'a' } } },
      ],
    });
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.issues[0]?.path).toBe('/ops/0/element/props');
  });
});
