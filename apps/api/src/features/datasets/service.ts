import {
  DatasetColumn,
  JsonObject,
  ReadToolName,
  newId,
  type ReadToolResult,
  type DatasetRowsPage,
  type DatasetRowsQuery,
  type Principal,
} from '@caselens/contracts';
import type { Database, Executor } from '@caselens/db';
import { z } from 'zod';

import { notFound } from '../../platform/errors';
import { decodeCursor, encodeCursor } from '../../platform/http';
import type { SessionsService } from '../sessions';
import { describePreview, previewFor } from './agent-preview';
import { inWords } from './display-words';
import { createDatasetsRepository } from './repository';

const RowCursor = z.object({ idx: z.number().int().min(0) });

const CreateDatasetInput = z.object({
  sessionId: z.string().min(1),
  runId: z.string().min(1).optional(),
  toolName: z.string().min(1),
  columns: z.array(DatasetColumn),
  rows: z.array(JsonObject),
});
export type CreateDatasetInput = z.input<typeof CreateDatasetInput>;

export interface DatasetsDeps {
  sessions: Pick<SessionsService, 'getSessionForOrg' | 'getVisibleSession'>;
}

export function createDatasetsService(db: Database, { sessions }: DatasetsDeps) {
  const repository = createDatasetsRepository(db);

  return {
    async createDataset(organizationId: string, input: CreateDatasetInput, executor?: Executor) {
      const dataset = CreateDatasetInput.parse(input);
      await sessions.getSessionForOrg(organizationId, dataset.sessionId, executor);
      const id = newId('dataset');
      const { preview, ...described } = previewFor(dataset.toolName, dataset.rows);
      await repository.insert(
        organizationId,
        {
          id,
          sessionId: dataset.sessionId,
          runId: dataset.runId ?? null,
          toolName: dataset.toolName,
          columns: dataset.columns,
          preview,
        },
        dataset.rows,
        executor,
      );
      return { id, rowCount: dataset.rows.length, preview, ...described };
    },

    /** The order that `getOrder` stored in this session, as a view refers to it; else null. */
    async findOrderRow(
      organizationId: string,
      sessionId: string,
      datasetId: string,
      executor?: Executor,
    ): Promise<JsonObject | null> {
      const lookup = { datasetId, toolName: ReadToolName.enum.getOrder };
      return (await repository.findFirstRow(organizationId, sessionId, lookup, executor)) ?? null;
    },

    async listForRun(
      organizationId: string,
      sessionId: string,
      runId: string,
    ): Promise<{ tool: ReadToolName; result: ReadToolResult }[]> {
      const found = await repository.listByRun(organizationId, sessionId, runId);
      const loaded: { tool: ReadToolName; result: ReadToolResult }[] = [];
      for (const dataset of found) {
        const tool = ReadToolName.safeParse(dataset.toolName);
        if (!tool.success) continue;
        const { id, rowCount, columns, preview } = dataset;
        const stored = await repository.pageRows(organizationId, id, -1, rowCount);
        const rows = stored.map(({ row }) => row);
        loaded.push({
          tool: tool.data,
          result: {
            datasetId: id,
            rowCount,
            columns,
            preview,
            ...describePreview(tool.data, rows, preview),
          },
        });
      }
      return loaded;
    },

    async getRowsPage(
      principal: Principal,
      sessionId: string,
      datasetId: string,
      query: DatasetRowsQuery,
    ): Promise<DatasetRowsPage> {
      const session = await sessions.getVisibleSession(principal, sessionId);
      const dataset = await repository.findInSession(
        principal.organizationId,
        session.id,
        datasetId,
      );
      if (!dataset) throw notFound('Dataset');
      const afterIdx = query.cursor === undefined ? -1 : decodeCursor(RowCursor, query.cursor).idx;
      const rows = await repository.pageRows(
        principal.organizationId,
        dataset.id,
        afterIdx,
        query.limit + 1,
      );
      const items = rows
        .slice(0, query.limit)
        .map(({ idx, row }) => ({ idx, row: inWords(dataset.toolName, row) }));
      const last = items.at(-1);
      return {
        datasetId: dataset.id,
        columns: dataset.columns,
        rowCount: dataset.rowCount,
        items,
        nextCursor: rows.length > query.limit && last ? encodeCursor({ idx: last.idx }) : null,
      };
    },
  };
}

export type DatasetsService = ReturnType<typeof createDatasetsService>;
