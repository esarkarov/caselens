import { z } from 'zod';
import { Surface, checkGraph, getElement, JsonValue, type GraphIssue } from './ui-schema';

export type ChildPolicy = 'none' | 'any' | readonly string[];
/** The catalog, not the model, decides where an event goes. */
export type EventRoute = 'local' | 'data' | 'agent' | 'action';

export interface ComponentDef<P extends z.ZodType = z.ZodType> {
  readonly type: string;
  readonly version: number;
  readonly description: string; // goes into the model prompt
  readonly props: P;
  readonly children: ChildPolicy;
  readonly events: Readonly<Record<string, EventRoute>>;
}

export const defineComponent = <P extends z.ZodType>(def: ComponentDef<P>): ComponentDef<P> => def;

export const ActionRef = z.strictObject({
  actionId: z.enum(['issueRefund', 'sendReply', 'escalateCase', 'addNote']),
  args: z.record(z.string().max(64), JsonValue),
});
export type ActionRef = z.infer<typeof ActionRef>;

const Text = defineComponent({
  type: 'Text',
  version: 1,
  description: 'Plain text. Never HTML or markdown.',
  props: z.strictObject({
    text: z.string().max(2000),
    tone: z.enum(['default', 'muted', 'danger']).default('default'),
  }),
  children: 'none',
  events: {},
});

const Stack = defineComponent({
  type: 'Stack',
  version: 1,
  description: 'Lays out children in a row or column.',
  props: z.strictObject({
    direction: z.enum(['row', 'column']).default('column'),
    gap: z.enum(['sm', 'md', 'lg']).default('md'),
  }),
  children: 'any',
  events: {},
});

const DataTable = defineComponent({
  type: 'DataTable',
  version: 1,
  description: 'Table over a server-held dataset. Sorting is local; paging re-queries the server.',
  props: z.strictObject({
    datasetId: z.string().regex(/^ds_[a-z0-9]{8,32}$/),
    columns: z
      .array(
        z.strictObject({
          key: z.string().max(64),
          label: z.string().max(80),
          kind: z.enum(['text', 'number', 'money', 'date', 'badge']).default('text'),
        }),
      )
      .min(1)
      .max(20),
    pageSize: z.number().int().min(5).max(100).default(25),
  }),
  children: 'none',
  events: { sort: 'local', page: 'data', rowSelect: 'agent' },
});

const ApprovalCard = defineComponent({
  type: 'ApprovalCard',
  version: 1,
  description:
    'Proposes exactly one catalogued action. The effect summary shown to the user is produced by the server, not by you.',
  props: z.strictObject({
    title: z.string().max(120),
    rationale: z.string().max(600),
    action: ActionRef,
  }),
  children: 'none',
  events: { approve: 'action', reject: 'agent' },
});

export const COMPONENTS = [Text, Stack, DataTable, ApprovalCard] as const;

export interface ValidationIssue {
  path: string;
  code: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; surface: Surface }
  | { ok: false; issues: ValidationIssue[] };

export function defineCatalog(version: string, defs: readonly ComponentDef[]) {
  const byKey = new Map(defs.map((d) => [`${d.type}@${d.version}`, d]));

  const get = (type: string, v: number) => byKey.get(`${type}@${v}`);

  /** Three layers: envelope shape, graph rules, per-component props. Returns parsed data (defaults applied). */
  function validateSurface(input: unknown, opts: { allowMissingChildren?: boolean } = {}): ValidationResult {
    const envelope = Surface.safeParse(input);
    if (!envelope.success) {
      return {
        ok: false,
        issues: envelope.error.issues.slice(0, 10).map((i) => ({
          path: '/' + i.path.join('/'),
          code: 'envelope',
          message: i.message,
        })),
      };
    }
    const surface = envelope.data;
    const issues: ValidationIssue[] = [];

    if (surface.catalogVersion !== version) {
      issues.push({ path: '/catalogVersion', code: 'catalog_version', message: `expected ${version}` });
    }
    for (const g of checkGraph(surface, opts) as GraphIssue[]) {
      issues.push({ path: `/elements/${g.id ?? ''}`, code: g.code, message: g.code });
    }

    const elements: Surface['elements'] = {};
    for (const [id, el] of Object.entries(surface.elements)) {
      const def = get(el.type, el.v);
      if (!def) {
        issues.push({ path: `/elements/${id}`, code: 'unknown_component', message: `${el.type}@${el.v}` });
        continue;
      }
      const props = def.props.safeParse(el.props);
      if (!props.success) {
        for (const i of props.error.issues.slice(0, 3)) {
          issues.push({ path: `/elements/${id}/props/${i.path.join('/')}`, code: 'props', message: i.message });
        }
        continue;
      }
      const kids = el.children ?? [];
      if (def.children === 'none' && kids.length > 0) {
        issues.push({ path: `/elements/${id}/children`, code: 'children_not_allowed', message: def.type });
      } else if (Array.isArray(def.children)) {
        for (const k of kids) {
          const kidType = getElement(surface, k)?.type;
          if (kidType && !def.children.includes(kidType)) {
            issues.push({ path: `/elements/${k}`, code: 'child_type_not_allowed', message: kidType });
          }
        }
      }
      elements[id] = { ...el, props: props.data as Record<string, unknown> };
    }

    if (issues.length > 0) return { ok: false, issues: issues.slice(0, 20) };
    return { ok: true, surface: { ...surface, elements } };
  }

  /** What the model is shown: per-component JSON Schema generated from the same Zod definitions. */
  function describeForModel() {
    return defs.map((d) => ({
      type: d.type,
      version: d.version,
      description: d.description,
      children: d.children,
      events: d.events,
      propsSchema: z.toJSONSchema(d.props),
    }));
  }

  return { version, defs, get, validateSurface, describeForModel };
}

export const catalog = defineCatalog('2026.11', COMPONENTS);
