import {
  DatasetColumn,
  JsonObject,
  READ_PREVIEW_MAX_ROWS,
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
import { decodeCursor, encodeCursor, parseInput } from '../../platform/http';
import type { CasesService } from '../cases';
import type { SessionsService } from '../sessions';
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
  sessions: Pick<SessionsService, 'getSessionForOrg'>;
  cases: Pick<CasesService, 'getVisible'>;
}

export function createDatasetsService(db: Database, { sessions, cases }: DatasetsDeps) {
  const repository = createDatasetsRepository(db);

  return {
    async createDataset(organizationId: string, input: CreateDatasetInput, executor?: Executor) {
      const dataset = parseInput(CreateDatasetInput, input, 'body');
      await sessions.getSessionForOrg(organizationId, dataset.sessionId, executor);
      const id = newId('dataset');
      const preview = dataset.rows.slice(0, READ_PREVIEW_MAX_ROWS);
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
      return { id, rowCount: dataset.rows.length, preview };
    },

    async listForRun(
      organizationId: string,
      sessionId: string,
      runId: string,
    ): Promise<{ tool: ReadToolName; result: ReadToolResult }[]> {
      const rows = await repository.listByRun(organizationId, sessionId, runId);
      return rows.flatMap((row) => {
        const tool = ReadToolName.safeParse(row.toolName);
        if (!tool.success) return [];
        return [
          {
            tool: tool.data,
            result: {
              datasetId: row.id,
              rowCount: row.rowCount,
              columns: row.columns,
              preview: row.preview,
            },
          },
        ];
      });
    },

    async getRowsPage(
      principal: Principal,
      sessionId: string,
      datasetId: string,
      query: DatasetRowsQuery,
    ): Promise<DatasetRowsPage> {
      const session = await sessions.getSessionForOrg(principal.organizationId, sessionId);
      await cases.getVisible(principal, session.caseId);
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
      const items = rows.slice(0, query.limit);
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
