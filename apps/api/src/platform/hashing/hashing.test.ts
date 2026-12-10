import { describe, expect, it } from 'vitest';

import { canonicalJson, hashJson } from './index';

describe('hashJson', () => {
  it('ignores object key order, at every depth', () => {
    expect(hashJson({ a: 1, b: { c: [1, { d: 2, e: 3 }] } })).toBe(
      hashJson({ b: { c: [1, { e: 3, d: 2 }] }, a: 1 }),
    );
  });

  it('tells apart values that differ in type, array order or content', () => {
    const base = hashJson({ amountMinor: 5000, items: [1, 2] });
    expect(hashJson({ amountMinor: '5000', items: [1, 2] })).not.toBe(base);
    expect(hashJson({ amountMinor: 5000, items: [2, 1] })).not.toBe(base);
    expect(hashJson({ amountMinor: 5000, items: [1, 2], extra: null })).not.toBe(base);
  });

  it('is a SHA-256 hex digest', () => {
    expect(hashJson({})).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('canonicalJson', () => {
  it('serializes a value alike whatever its key order, at every depth', () => {
    const value = { b: { y: 1, x: [{ q: 1, p: 2 }] }, a: 'v' };

    expect(canonicalJson({ a: 'v', b: { x: [{ p: 2, q: 1 }], y: 1 } })).toBe(canonicalJson(value));
    expect(JSON.parse(canonicalJson(value))).toEqual(value);
  });
});
