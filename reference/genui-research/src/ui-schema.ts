import { z } from 'zod';

export const SCHEMA_VERSION = 1 as const;

export const LIMITS = {
  maxElements: 300,
  maxDepth: 8,
  maxChildren: 50,
  maxStringLength: 4000,
  maxOpsPerPatch: 100,
} as const;

const RESERVED_IDS = new Set(['constructor', 'prototype', 'proto', 'tostring', 'valueof', 'hasownproperty']);
export const ElementId = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{0,63}$/)
  .refine((id) => !RESERVED_IDS.has(id), { message: 'reserved id' });
export const JsonPointer = z.string().max(200).regex(/^(\/[A-Za-z0-9_~-]*)+$/);

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export const JsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string().max(LIMITS.maxStringLength),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValue).max(200),
    z.record(z.string().max(64), JsonValue),
  ]),
);

export const Condition = z.strictObject({ path: JsonPointer, equals: JsonValue });

export const Element = z.strictObject({
  type: z.string().min(1).max(64),
  v: z.number().int().min(1).max(999).default(1),
  props: z.record(z.string().max(64), z.unknown()).default({}),
  children: z.array(ElementId).max(LIMITS.maxChildren).optional(),
  visibleWhen: Condition.optional(),
});
export type Element = z.infer<typeof Element>;

export const Surface = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  catalogVersion: z.string().max(32),
  surfaceId: ElementId,
  rev: z.number().int().nonnegative(),
  root: ElementId,
  elements: z.record(ElementId, Element),
  state: z.record(z.string().max(64), JsonValue).default({}),
});
export type Surface = z.infer<typeof Surface>;

export const SurfaceOp = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('upsert'), id: ElementId, element: Element }),
  z.strictObject({ op: z.literal('remove'), id: ElementId }),
  z.strictObject({ op: z.literal('setState'), path: JsonPointer, value: JsonValue }),
]);
export type SurfaceOp = z.infer<typeof SurfaceOp>;

export const SurfacePatch = z.strictObject({
  surfaceId: ElementId,
  baseRev: z.number().int().nonnegative(),
  ops: z.array(SurfaceOp).min(1).max(LIMITS.maxOpsPerPatch),
});
export type SurfacePatch = z.infer<typeof SurfacePatch>;

/** Own-property lookup: a plain-object map must never resolve inherited names such as "constructor". */
export const getElement = (surface: Surface, id: string): Element | undefined =>
  Object.hasOwn(surface.elements, id) ? surface.elements[id] : undefined;

export type GraphIssueCode =
  | 'too_many_elements'
  | 'missing_root'
  | 'missing_child'
  | 'cycle'
  | 'too_deep'
  | 'multiple_parents'
  | 'orphan';

export interface GraphIssue {
  code: GraphIssueCode;
  id?: string;
}

/**
 * Structural checks that a per-field schema cannot express.
 * Recursion depth is bounded by LIMITS.maxDepth, so hostile input cannot overflow the stack.
 */
export function checkGraph(surface: Surface, opts: { allowMissingChildren?: boolean } = {}): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const ids = Object.keys(surface.elements);
  if (ids.length > LIMITS.maxElements) return [{ code: 'too_many_elements' }];
  if (!getElement(surface, surface.root)) return [{ code: 'missing_root', id: surface.root }];

  const seen = new Set<string>();
  const onPath = new Set<string>();

  const walk = (id: string, depth: number): void => {
    if (depth > LIMITS.maxDepth) {
      issues.push({ code: 'too_deep', id });
      return;
    }
    if (onPath.has(id)) {
      issues.push({ code: 'cycle', id });
      return;
    }
    if (seen.has(id)) {
      issues.push({ code: 'multiple_parents', id });
      return;
    }
    seen.add(id);
    onPath.add(id);
    for (const childId of getElement(surface, id)?.children ?? []) {
      if (!getElement(surface, childId)) {
        if (!opts.allowMissingChildren) issues.push({ code: 'missing_child', id: childId });
        continue;
      }
      walk(childId, depth + 1);
    }
    onPath.delete(id);
  };

  walk(surface.root, 0);
  for (const id of ids) if (!seen.has(id)) issues.push({ code: 'orphan', id });
  return issues;
}
