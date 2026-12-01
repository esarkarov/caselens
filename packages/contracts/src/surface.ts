import { z } from 'zod';

import type { JsonValue } from './datasets';

export const SCHEMA_VERSION = 1;

export const LIMITS = {
  maxElements: 300,
  maxDepth: 8,
  maxChildren: 50,
  maxStringLength: 4000,
  maxOpsPerPatch: 100,
  maxArrayLength: 200,
  maxKeyLength: 64,
  maxJsonNesting: 16,
  maxPointerSegments: 8,
} as const;

export const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

export const RESERVED_ELEMENT_IDS: ReadonlySet<string> = new Set([
  'constructor',
  'prototype',
  'proto',
  'tostring',
  'tolocalestring',
  'valueof',
  'hasownproperty',
  'isprototypeof',
  'propertyisenumerable',
]);

export const ElementId = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{0,63}$/, 'Expected a lowercase element id')
  .refine((id) => !RESERVED_ELEMENT_IDS.has(id), { error: 'Reserved element id' });
export type ElementId = z.infer<typeof ElementId>;

export const StateKey = z
  .string()
  .min(1)
  .max(LIMITS.maxKeyLength)
  .refine((key) => !FORBIDDEN_KEYS.has(key), { error: 'Forbidden key' });

export const BoundedJsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string().max(LIMITS.maxStringLength),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(BoundedJsonValue).max(LIMITS.maxArrayLength),
    z.record(StateKey, BoundedJsonValue),
  ]),
);

export const BoundedJsonObject = z.record(StateKey, BoundedJsonValue);
export type BoundedJsonObject = z.infer<typeof BoundedJsonObject>;

export const JsonPointer = z
  .string()
  .max(200)
  .regex(/^(\/(?:[A-Za-z0-9_-]|~[01])+)+$/, 'Expected a JSON Pointer such as /filters/status')
  .refine(
    (pointer) => {
      const segments = decodePointer(pointer);
      return (
        segments.length <= LIMITS.maxPointerSegments &&
        !segments.some((segment) => FORBIDDEN_KEYS.has(segment))
      );
    },
    { error: 'Forbidden or too deep JSON Pointer' },
  );
export type JsonPointer = z.infer<typeof JsonPointer>;

export function decodePointer(pointer: string): string[] {
  return pointer
    .split('/')
    .slice(1)
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
}

export const Condition = z.strictObject({ path: JsonPointer, equals: BoundedJsonValue });
export type Condition = z.infer<typeof Condition>;

export const ComponentType = z.string().regex(/^[A-Z][A-Za-z0-9]{0,63}$/);

export const Element = z.strictObject({
  id: ElementId,
  type: ComponentType,
  v: z.number().int().min(1).max(999).default(1),
  props: BoundedJsonObject.default({}),
  children: z.array(ElementId).max(LIMITS.maxChildren).optional(),
  visibleWhen: Condition.optional(),
});
export type Element = z.infer<typeof Element>;

export const CatalogVersion = z.string().regex(/^[0-9]{4}\.[0-9]{2}$/);
export type CatalogVersion = z.infer<typeof CatalogVersion>;

export const Surface = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  catalogVersion: CatalogVersion,
  surfaceId: ElementId,
  rev: z.number().int().nonnegative(),
  root: ElementId,
  elements: z.record(ElementId, Element),
  state: BoundedJsonObject.default({}),
});
export type Surface = z.infer<typeof Surface>;

export const SurfaceOp = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('upsert'), element: Element }),
  z.strictObject({ op: z.literal('remove'), id: ElementId }),
  z.strictObject({ op: z.literal('setState'), path: JsonPointer, value: BoundedJsonValue }),
]);
export type SurfaceOp = z.infer<typeof SurfaceOp>;

export const SurfacePatch = z.strictObject({
  surfaceId: ElementId,
  baseRev: z.number().int().nonnegative(),
  ops: z.array(SurfaceOp).min(1).max(LIMITS.maxOpsPerPatch),
});
export type SurfacePatch = z.infer<typeof SurfacePatch>;
