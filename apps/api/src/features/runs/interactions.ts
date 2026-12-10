import {
  ApprovalCard,
  DataTable,
  DraftEditor,
  FilterBar,
  Form,
  catalog,
  eventRoute,
} from '@caselens/catalog';
import {
  JsonObject,
  type ActionId,
  type BoundedJsonObject,
  type Element,
  type ErrorIssue,
  type Interaction,
} from '@caselens/contracts';
import { z } from 'zod';

export const MAX_INTERACTION_CHARS = 16_000;
const MAX_ROW_INDEX = 100_000;
const MAX_FILTER_TEXT = 200;
const MAX_REASON = 500;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** What is stored in `messages.interaction` and shown to the model as one labeled data block. */
export type StoredInteraction = {
  readonly elementId: string;
  readonly component: string;
  readonly event: string;
  readonly values: JsonObject;
};

export interface RejectedOffer {
  readonly actionId: ActionId;
  readonly args: BoundedJsonObject;
  readonly reason: string;
}

export type ReadInteraction =
  | {
      readonly ok: true;
      readonly content: string;
      readonly interaction: StoredInteraction;
      readonly rejected: RejectedOffer | null;
    }
  | { readonly ok: false; readonly issues: ErrorIssue[] };

/** The message text of an interaction run: a fixed server sentence, never a submitted value. */
const CONTENT = {
  reject: 'The reviewer rejected the proposed action.',
  revise: 'The reviewer asked for a revision of the draft.',
  rowSelect: 'The reviewer selected a table row.',
  submit: 'The reviewer submitted a form.',
  apply: 'The reviewer applied filters.',
} as const;

type FormField = z.output<typeof Form.props>['fields'][number];
type FilterField = z.output<typeof FilterBar.props>['filters'][number];

const optional = <T extends z.ZodType>(schema: T, required: boolean) =>
  required ? schema : schema.nullable();

function formValue(field: FormField): z.ZodType {
  switch (field.kind) {
    case 'text':
    case 'textarea':
      return optional(z.string().trim().min(1).max(field.maxLength), field.required);
    case 'email':
      return optional(z.string().max(320).regex(EMAIL), field.required);
    case 'date':
      return optional(z.string().regex(DATE), field.required);
    case 'select':
      return optional(z.enum(field.options.map((option) => option.value)), field.required);
    case 'checkbox':
      return field.required ? z.literal(true) : z.boolean();
    case 'number': {
      let number = z.number();
      if (field.integer) number = number.int();
      if (field.min !== undefined) number = number.min(field.min);
      if (field.max !== undefined) number = number.max(field.max);
      return optional(number, field.required);
    }
  }
}

function filterValue(filter: FilterField): z.ZodType {
  switch (filter.kind) {
    case 'select':
      return z.enum(filter.options.map((option) => option.value)).nullable();
    case 'text':
      return z.string().trim().min(1).max(MAX_FILTER_TEXT).nullable();
    case 'date':
      return z.string().regex(DATE).nullable();
  }
}

const valuesOf = <F extends { readonly name: string }>(
  fields: readonly F[],
  value: (field: F) => z.ZodType,
): z.ZodType<JsonObject> =>
  z
    .strictObject(Object.fromEntries(fields.map((field) => [field.name, value(field)])))
    .pipe(JsonObject);

type Accepted =
  | { readonly kind: 'values'; readonly schema: z.ZodType<JsonObject> }
  | { readonly kind: 'reject'; readonly offer: Omit<RejectedOffer, 'reason'> };

const RejectPayload = (actionId: ActionId) =>
  z.strictObject({
    actionId: z.literal(actionId),
    reason: z.string().trim().min(1).max(MAX_REASON),
  });

/** What an element accepts for an agent-routed event, read from its stored props. */
function accepted(element: Element, event: string): Accepted | null {
  if (element.type === ApprovalCard.type && event === 'reject') {
    const props = ApprovalCard.props.safeParse(element.props);
    if (!props.success) return null;
    const { actionId, args } = props.data.action;
    return { kind: 'reject', offer: { actionId, args } };
  }
  if (element.type === DraftEditor.type && event === 'revise') {
    if (!DraftEditor.props.safeParse(element.props).success) return null;
    return {
      kind: 'values',
      schema: z.strictObject({ body: z.string().trim().min(1).max(4000) }),
    };
  }
  if (element.type === DataTable.type && event === 'rowSelect') {
    const props = DataTable.props.safeParse(element.props);
    if (!props.success || !props.data.selectable) return null;
    return {
      kind: 'values',
      schema: z.strictObject({ idx: z.number().int().min(0).max(MAX_ROW_INDEX) }),
    };
  }
  if (element.type === Form.type && event === 'submit') {
    const props = Form.props.safeParse(element.props);
    if (!props.success) return null;
    return { kind: 'values', schema: valuesOf(props.data.fields, formValue) };
  }
  if (element.type === FilterBar.type && event === 'apply') {
    const props = FilterBar.props.safeParse(element.props);
    if (!props.success) return null;
    return { kind: 'values', schema: valuesOf(props.data.filters, filterValue) };
  }
  return null;
}

const payloadIssues = (error: z.ZodError): ErrorIssue[] =>
  error.issues.map((issue) => ({
    path: `/payload${issue.path.map((part) => `/${String(part)}`).join('')}`,
    message: issue.message,
  }));

const isContentEvent = (event: string): event is keyof typeof CONTENT =>
  Object.hasOwn(CONTENT, event);

/**
 * Checks an interaction against the element of the stored surface it names: the event must be
 * declared by the catalog with the `agent` route, and the payload must be what that element
 * accepts. Values are returned for storage apart from the message text.
 */
export function readInteraction(
  element: Element,
  request: Pick<Interaction, 'event' | 'route' | 'payload'>,
): ReadInteraction {
  const def = catalog.get(element.type, element.v);
  const declared = def ? eventRoute(def, request.event) : undefined;
  if (declared !== 'agent' || request.route !== 'agent' || !isContentEvent(request.event)) {
    return {
      ok: false,
      issues: [
        { path: '/event', message: 'The element accepts no agent interaction by that name' },
      ],
    };
  }
  const accepts = accepted(element, request.event);
  if (!accepts) {
    return { ok: false, issues: [{ path: '/elementId', message: 'The element accepts no input' }] };
  }
  let values: JsonObject;
  let rejected: RejectedOffer | null = null;
  if (accepts.kind === 'reject') {
    const parsed = RejectPayload(accepts.offer.actionId).safeParse(request.payload);
    if (!parsed.success) return { ok: false, issues: payloadIssues(parsed.error) };
    rejected = { ...accepts.offer, reason: parsed.data.reason };
    values = { ...rejected };
  } else {
    const parsed = accepts.schema.safeParse(request.payload);
    if (!parsed.success) return { ok: false, issues: payloadIssues(parsed.error) };
    values = parsed.data;
  }
  const interaction: StoredInteraction = {
    elementId: element.id,
    component: element.type,
    event: request.event,
    values,
  };
  if (JSON.stringify(interaction).length > MAX_INTERACTION_CHARS) {
    return { ok: false, issues: [{ path: '/payload', message: 'The interaction is too large' }] };
  }
  return { ok: true, content: CONTENT[request.event], interaction, rejected };
}
