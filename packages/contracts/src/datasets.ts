import { z } from 'zod';

import { DatasetId, SessionId } from './ids';
import { PageQuery, pageOf } from './pagination';

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export const JsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValue),
    z.record(z.string(), JsonValue),
  ]),
);

export const JsonObject = z.record(z.string(), JsonValue);
export type JsonObject = z.infer<typeof JsonObject>;

export const DatasetColumn = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
});
export type DatasetColumn = z.infer<typeof DatasetColumn>;

export const DatasetRow = z.object({
  idx: z.number().int().min(0),
  row: JsonObject,
});
export type DatasetRow = z.infer<typeof DatasetRow>;

export const DatasetParams = z.object({ id: SessionId, dsId: DatasetId });
export type DatasetParams = z.infer<typeof DatasetParams>;

export const DatasetRowsQuery = PageQuery;
export type DatasetRowsQuery = z.infer<typeof DatasetRowsQuery>;

export const DatasetRowsPage = pageOf(DatasetRow).extend({
  datasetId: DatasetId,
  columns: z.array(DatasetColumn),
  rowCount: z.number().int().min(0),
});
export type DatasetRowsPage = z.infer<typeof DatasetRowsPage>;
