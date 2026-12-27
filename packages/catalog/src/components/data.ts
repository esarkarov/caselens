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
    orderDatasetId: DatasetId.optional(),
  }),
  children: 'none',
  events: { page: 'data' },
});

export const WeekdayCount = defineComponent({
  type: 'WeekdayCount',
  version: 1,
  group: 'data',
  description:
    'The weekdays from the promised date of the order to its delivery, counted by the server. orderDatasetId is the datasetId of getOrder. You never write a date of the order or a number. questionedDates: dates in weekdaysAfterPromise that may be non-working days, each with a short reason.',
  props: z.strictObject({
    orderDatasetId: DatasetId,
    questionedDates: z
      .array(z.strictObject({ date: z.iso.date(), reason: text(160) }))
      .max(3)
      .refine((dates) => new Set(dates.map(({ date }) => date)).size === dates.length, {
        error: 'Question each date only once',
      })
      .optional(),
  }),
  children: 'none',
  events: {},
});

export const Metric = defineComponent({
  type: 'Metric',
  version: 1,
  group: 'data',
  description:
    'One number about a server-held dataset: its row count, taken from the dataset metadata on the server. You never write the number yourself.',
  props: z.strictObject({
    label: text(80),
    datasetId: DatasetId,
    measure: z.strictObject({ kind: z.literal('count') }),
    hint: text(200).optional(),
  }),
  children: 'none',
  events: {},
});
