import { createHash } from 'node:crypto';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  }
  return value;
}

/** JSON with object keys sorted at every depth, so a value read back from `jsonb` serializes alike. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonical(value));
}

/** SHA-256 of the JSON value with its object keys sorted, so key order does not change it. */
export function hashJson(value: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = canonicalJson(value);
  } catch {
    serialized = undefined;
  }
  return createHash('sha256')
    .update(serialized ?? 'unserializable')
    .digest('hex');
}
