import { z } from 'zod';

import { defineComponent } from '../define';
import { FieldKey, StatePath, text } from '../tokens';

const fieldBase = {
  name: FieldKey,
  label: text(80),
  help: text(200).optional(),
  required: z.boolean().default(false),
};

const Option = z.strictObject({ value: z.string().min(1).max(64), label: text(80) });
const Options = z.array(Option).min(1).max(20);

const FormField = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.enum(['text', 'textarea']),
    ...fieldBase,
    maxLength: z.number().int().min(1).max(2000).default(500),
  }),
  z.strictObject({ kind: z.literal('email'), ...fieldBase }),
  z.strictObject({
    kind: z.literal('number'),
    ...fieldBase,
    min: z.number().optional(),
    max: z.number().optional(),
    integer: z.boolean().default(false),
  }),
  z.strictObject({ kind: z.literal('date'), ...fieldBase }),
  z.strictObject({ kind: z.literal('select'), ...fieldBase, options: Options }),
  z.strictObject({ kind: z.literal('checkbox'), ...fieldBase }),
]);

const FilterField = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('select'), name: FieldKey, label: text(80), options: Options }),
  z.strictObject({ kind: z.literal('text'), name: FieldKey, label: text(80) }),
  z.strictObject({ kind: z.literal('date'), name: FieldKey, label: text(80) }),
]);

const uniqueNames = (fields: readonly { name: string }[]) =>
  new Set(fields.map((field) => field.name)).size === fields.length;

export const Form = defineComponent({
  type: 'Form',
  version: 1,
  group: 'input',
  description:
    'Asks the user for missing facts. Field kinds and validation are fixed. Initial values are read from state at statePath; on submit the values are sent to you and stored there.',
  props: z.strictObject({
    title: text(120),
    description: text(600).optional(),
    statePath: StatePath,
    fields: z
      .array(FormField)
      .min(1)
      .max(12)
      .refine(uniqueNames, { error: 'Field names must be unique' }),
    submitLabel: text(40).default('Submit'),
  }),
  children: 'none',
  events: { submit: 'agent' },
});

export const FilterBar = defineComponent({
  type: 'FilterBar',
  version: 1,
  group: 'input',
  description:
    'Filters the user can apply. Current values are read from state at statePath; applying sends them to you so you can re-plan.',
  props: z.strictObject({
    label: text(120),
    statePath: StatePath,
    filters: z
      .array(FilterField)
      .min(1)
      .max(6)
      .refine(uniqueNames, { error: 'Filter names must be unique' }),
    applyLabel: text(40).default('Apply filters'),
  }),
  children: 'none',
  events: { apply: 'agent' },
});
