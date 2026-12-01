import { createHash } from 'node:crypto';

import type { JsonObject } from '@caselens/contracts';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  }
  return value;
}

export function hashArgs(args: unknown): string {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(canonical(args));
  } catch {
    serialized = undefined;
  }
  return createHash('sha256')
    .update(serialized ?? 'unserializable')
    .digest('hex');
}

function describe(value: unknown): string {
  if (typeof value === 'string') return `string(${String(value.length)})`;
  if (Array.isArray(value)) return `array(${String(value.length)})`;
  if (typeof value === 'object' && value !== null) {
    return `object(${String(Object.keys(value).length)} keys)`;
  }
  return value === null ? 'null' : typeof value;
}

export function summarizeArgs(args: unknown): JsonObject {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return { value: describe(args) };
  }
  return Object.fromEntries(
    Object.entries(args)
      .slice(0, 20)
      .map(([key, value]) => [key.slice(0, 64), describe(value)]),
  );
}
