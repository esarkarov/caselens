import type { DatasetColumn, JsonObject } from '@caselens/contracts';
import {
  and,
  asc,
  datasetRows,
  datasets,
  eq,
  gt,
  type Database,
  type Executor,
} from '@caselens/db';

export type DatasetRecord = typeof datasets.$inferSelect;

const INSERT_CHUNK = 500;

export function createDatasetsRepository(db: Database) {
  return {
    async insert(
      organizationId: string,
      dataset: {
        id: string;
        sessionId: string;
        runId: string | null;
        toolName: string;
        columns: DatasetColumn[];
        preview: JsonObject[];
      },
      rows: JsonObject[],
      executor: Executor = db,
    ): Promise<void> {
      await executor.transaction(async (tx) => {
        await tx.insert(datasets).values({ ...dataset, organizationId, rowCount: rows.length });
        for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
          await tx.insert(datasetRows).values(
            rows.slice(start, start + INSERT_CHUNK).map((row, offset) => ({
              organizationId,
              datasetId: dataset.id,
              idx: start + offset,
              row,
            })),
          );
        }
      });
    },

    async findInSession(
      organizationId: string,
      sessionId: string,
      datasetId: string,
    ): Promise<DatasetRecord | undefined> {
      const [row] = await db
        .select()
        .from(datasets)
        .where(
          and(
            eq(datasets.organizationId, organizationId),
            eq(datasets.sessionId, sessionId),
            eq(datasets.id, datasetId),
          ),
        )
        .limit(1);
      return row;
    },

    /** The first row of what one lookup stored in this session. */
    async findFirstRow(
      organizationId: string,
      sessionId: string,
      { datasetId, toolName }: { datasetId: string; toolName: string },
      executor: Executor = db,
    ): Promise<JsonObject | undefined> {
      const [found] = await executor
        .select({ row: datasetRows.row })
        .from(datasetRows)
        .innerJoin(
          datasets,
          and(
            eq(datasets.organizationId, datasetRows.organizationId),
            eq(datasets.id, datasetRows.datasetId),
          ),
        )
        .where(
          and(
            eq(datasetRows.organizationId, organizationId),
            eq(datasets.organizationId, organizationId),
            eq(datasets.sessionId, sessionId),
            eq(datasets.id, datasetId),
            eq(datasets.toolName, toolName),
          ),
        )
        .orderBy(asc(datasetRows.idx))
        .limit(1);
      return found?.row;
    },

    listByRun(organizationId: string, sessionId: string, runId: string): Promise<DatasetRecord[]> {
      return db
        .select()
        .from(datasets)
        .where(
          and(
            eq(datasets.organizationId, organizationId),
            eq(datasets.sessionId, sessionId),
            eq(datasets.runId, runId),
          ),
        )
        .orderBy(asc(datasets.createdAt), asc(datasets.id));
    },

    pageRows(organizationId: string, datasetId: string, afterIdx: number, limit: number) {
      return db
        .select({ idx: datasetRows.idx, row: datasetRows.row })
        .from(datasetRows)
        .where(
          and(
            eq(datasetRows.organizationId, organizationId),
            eq(datasetRows.datasetId, datasetId),
            gt(datasetRows.idx, afterIdx),
          ),
        )
        .orderBy(asc(datasetRows.idx))
        .limit(limit);
    },
  };
}
