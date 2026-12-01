import { DatasetId } from '@caselens/contracts';
import { z } from 'zod';

import { defineComponent } from '../define';
import { ColumnKind, FieldKey, text } from '../tokens';

export const DataTable = defineComponent({
  type: 'DataTable',
  version: 1,
  group: 'data',
  description:
    'A table over a server-held dataset. Rows are loaded page by page; you only choose columns. Sorting stays in the browser.',
  props: z.strictObject({
    datasetId: DatasetId,
    caption: text(120),
    columns: z
      .array(z.strictObject({ key: FieldKey, label: text(80), kind: ColumnKind.default('text') }))
      .min(1)
      .max(12),
    pageSize: z.number().int().min(5).max(50).default(10),
    selectable: z.boolean().default(false),
  }),
  children: 'none',
  events: { sort: 'local', page: 'data', rowSelect: 'agent' },
});

export const Timeline = defineComponent({
  type: 'Timeline',
  version: 1,
  group: 'data',
  description:
    'A chronological list of events from a server-held dataset, for example shipment scans. Name the row fields for time, title and optional detail.',
  props: z.strictObject({
    datasetId: DatasetId,
    caption: text(120),
    timeField: FieldKey,
    titleField: FieldKey,
    detailField: FieldKey.optional(),
    order: z.enum(['asc', 'desc']).default('asc'),
    pageSize: z.number().int().min(5).max(50).default(20),
  }),
  children: 'none',
  events: { page: 'data' },
});

const Measure = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('count') }),
  z.strictObject({
    kind: z.enum(['sum', 'min', 'max']),
    field: FieldKey,
    format: z.enum(['number', 'money']).default('number'),
  }),
]);

export const Metric = defineComponent({
  type: 'Metric',
  version: 1,
  group: 'data',
  description:
    'One number computed in the browser from a server-held dataset: the row count, or the sum, min or max of a field. You never write the number yourself.',
  props: z.strictObject({
    label: text(80),
    datasetId: DatasetId,
    measure: Measure,
    hint: text(200).optional(),
  }),
  children: 'none',
  events: {},
});
