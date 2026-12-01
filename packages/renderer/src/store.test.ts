import { PatchError, RevMismatchError } from '@caselens/catalog';
import { describe, expect, it, vi } from 'vitest';

import { SurfaceValidationError, createSurfaceStore } from './store';
import { surfaceOf } from './test-utils';

const surface = () => surfaceOf({ root: { type: 'Text', props: { text: 'Hello' } } });

describe('createSurfaceStore', () => {
  it('parses the envelope on replace and applies defaults', () => {
    const store = createSurfaceStore();
    expect(store.get()).toBeNull();
    const parsed = store.replace(surface());
    expect(parsed.elements.root?.v).toBe(1);
    expect(parsed.state).toEqual({});
    expect(store.get()).toBe(parsed);
  });

  it('rejects envelopes with unknown keys, bad ids or hostile nesting', () => {
    const store = createSurfaceStore();
    expect(() => store.replace({ ...surface(), extra: true })).toThrow(SurfaceValidationError);
    expect(() =>
      store.replace(surfaceOf({ constructor: { type: 'Text' } }, { root: 'constructor' })),
    ).toThrow(SurfaceValidationError);
    let deep: unknown = 1;
    for (let index = 0; index < 100_000; index++) deep = [deep];
    expect(() => store.replace({ ...surface(), state: { deep } })).toThrow(SurfaceValidationError);
  });

  it('applies patches and surfaces rev and patch errors to the caller', () => {
    const store = createSurfaceStore(surface());
    const next = store.apply({
      surfaceId: 's1',
      baseRev: 3,
      ops: [{ op: 'setState', path: '/filters/status', value: 'open' }],
    });
    expect(next.rev).toBe(4);
    expect(next.state).toEqual({ filters: { status: 'open' } });
    expect(() =>
      store.apply({ surfaceId: 's1', baseRev: 3, ops: [{ op: 'remove', id: 'root' }] }),
    ).toThrow(RevMismatchError);
    expect(() =>
      store.apply({ surfaceId: 'other', baseRev: 4, ops: [{ op: 'remove', id: 'root' }] }),
    ).toThrow(PatchError);
    expect(() => store.apply({ surfaceId: 's1', baseRev: 4, ops: [] })).toThrow(
      SurfaceValidationError,
    );
    expect(store.get()?.rev).toBe(4);
  });

  it('writes local state without changing the server revision and notifies subscribers', () => {
    const store = createSurfaceStore(surface());
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.setState('/forms/missing', { reason: 'damaged' });
    expect(store.get()?.rev).toBe(3);
    expect(store.get()?.state).toEqual({ forms: { missing: { reason: 'damaged' } } });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.setState('/forms/missing', null);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
