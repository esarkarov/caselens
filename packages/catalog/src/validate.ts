import {
  LIMITS,
  Surface,
  SurfacePatch,
  type CatalogVersion,
  type Element,
  type EventRoute,
} from '@caselens/contracts';
import { z } from 'zod';

import { componentKey, type ChildPolicy, type ComponentDef } from './define';
import { checkGraph, getElement, type GraphOptions } from './graph';

export interface ValidationIssue {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

export interface ModelComponentDescription {
  readonly type: string;
  readonly version: number;
  readonly description: string;
  readonly children: ChildPolicy;
  readonly events: Readonly<Record<string, EventRoute>>;
  readonly propsSchema: Record<string, unknown>;
}

const MAX_ISSUES = 20;
const MAX_ENVELOPE_NESTING = LIMITS.maxJsonNesting + 8;

export const toModelJsonSchema = (schema: z.ZodType): Record<string, unknown> =>
  z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });

function exceedsNesting(input: unknown, max: number): boolean {
  const stack: [unknown, number][] = [[input, 0]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop() as [unknown, number];
    if (typeof node !== 'object' || node === null) continue;
    if (depth >= max) return true;
    for (const child of Object.values(node)) stack.push([child, depth + 1]);
  }
  return false;
}

const pointerPath = (segments: readonly PropertyKey[]): string =>
  segments.map((segment) => `/${String(segment)}`).join('');

const fromZod = (error: z.ZodError, prefix: string, limit: number): ValidationIssue[] =>
  error.issues.slice(0, limit).map((issue) => ({
    path: `${prefix}${pointerPath(issue.path)}`,
    code: issue.code,
    message: issue.message,
  }));

const tooDeep = (path: string): ValidationIssue => ({
  path,
  code: 'too_deep_json',
  message: `Nesting deeper than ${String(MAX_ENVELOPE_NESTING)} levels`,
});

export function defineCatalog(version: CatalogVersion, defs: readonly ComponentDef[]) {
  const byKey = new Map(defs.map((def) => [componentKey(def.type, def.version), def]));
  if (byKey.size !== defs.length) throw new Error('Duplicate component type@version');

  const get = (type: string, v: number): ComponentDef | undefined =>
    byKey.get(componentKey(type, v));

  function validateElement(
    element: Element,
    surface: Pick<Surface, 'elements'> | undefined,
    issues: ValidationIssue[],
    path: string,
  ): Element | undefined {
    const def = get(element.type, element.v);
    if (!def) {
      issues.push({
        path,
        code: 'unknown_component',
        message: `${componentKey(element.type, element.v)} is not in catalog ${version}`,
      });
      return undefined;
    }
    const props = def.props.safeParse(element.props);
    if (!props.success) {
      issues.push(...fromZod(props.error, `${path}/props`, 3));
      return undefined;
    }
    const childIds = element.children ?? [];
    if (def.children === 'none' && childIds.length > 0) {
      issues.push({
        path: `${path}/children`,
        code: 'children_not_allowed',
        message: `${def.type} takes no children`,
      });
    } else if (Array.isArray(def.children) && surface) {
      for (const childId of childIds) {
        const childType = getElement(surface, childId)?.type;
        if (childType !== undefined && !def.children.includes(childType)) {
          issues.push({
            path: `/elements/${childId}`,
            code: 'child_type_not_allowed',
            message: `${def.type} cannot contain ${childType}`,
          });
        }
      }
    }
    const childIssue = def.checkChildren?.(props.data, childIds);
    if (childIssue !== undefined) {
      issues.push({ path: `${path}/children`, code: 'children_mismatch', message: childIssue });
    }
    return { ...element, props: props.data as Element['props'] };
  }

  function validateSurface(input: unknown, options: GraphOptions = {}): ValidationResult<Surface> {
    if (exceedsNesting(input, MAX_ENVELOPE_NESTING)) return { ok: false, issues: [tooDeep('')] };
    const raw = input as { elements?: unknown } | null;
    if (
      typeof raw?.elements === 'object' &&
      raw.elements !== null &&
      Object.keys(raw.elements).length > LIMITS.maxElements
    ) {
      return {
        ok: false,
        issues: [
          {
            path: '/elements',
            code: 'too_many_elements',
            message: `More than ${String(LIMITS.maxElements)} elements`,
          },
        ],
      };
    }

    const envelope = Surface.safeParse(input);
    if (!envelope.success) return { ok: false, issues: fromZod(envelope.error, '', 10) };
    const surface = envelope.data;
    const issues: ValidationIssue[] = [];

    if (surface.catalogVersion !== version) {
      issues.push({
        path: '/catalogVersion',
        code: 'catalog_version',
        message: `Expected catalog ${version}`,
      });
    }
    for (const graphIssue of checkGraph(surface, options)) {
      issues.push({
        path: `/elements/${graphIssue.id ?? ''}`,
        code: graphIssue.code,
        message: graphIssue.code.replaceAll('_', ' '),
      });
    }

    const elements: Record<string, Element> = {};
    for (const [id, element] of Object.entries(surface.elements)) {
      const parsed = validateElement(element, surface, issues, `/elements/${id}`);
      if (parsed) elements[id] = parsed;
    }

    if (issues.length > 0) return { ok: false, issues: issues.slice(0, MAX_ISSUES) };
    return { ok: true, value: { ...surface, elements } };
  }

  function validatePatch(input: unknown): ValidationResult<SurfacePatch> {
    if (exceedsNesting(input, MAX_ENVELOPE_NESTING)) return { ok: false, issues: [tooDeep('')] };
    const envelope = SurfacePatch.safeParse(input);
    if (!envelope.success) return { ok: false, issues: fromZod(envelope.error, '', 10) };

    const issues: ValidationIssue[] = [];
    const ops = envelope.data.ops.map((op, index) => {
      if (op.op !== 'upsert') return op;
      const element = validateElement(
        op.element,
        undefined,
        issues,
        `/ops/${String(index)}/element`,
      );
      return element ? { ...op, element } : op;
    });

    if (issues.length > 0) return { ok: false, issues: issues.slice(0, MAX_ISSUES) };
    return { ok: true, value: { ...envelope.data, ops } };
  }

  function describeForModel(): ModelComponentDescription[] {
    return defs.map((def) => ({
      type: def.type,
      version: def.version,
      description: def.description,
      children: def.children,
      events: def.events,
      propsSchema: toModelJsonSchema(def.props),
    }));
  }

  return Object.freeze({ version, defs, get, validateSurface, validatePatch, describeForModel });
}

export type Catalog = ReturnType<typeof defineCatalog>;
