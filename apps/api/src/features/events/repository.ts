import type { JsonObject, RunErrorCode } from '@caselens/contracts';
import {
  and,
  asc,
  desc,
  eq,
  events,
  gt,
  inArray,
  isNotNull,
  runs,
  sql,
  type Executor,
} from '@caselens/db';

export interface EventInsert {
  sessionId: string;
  seq: number;
  runId: string | null;
  type: string;
  payload: JsonObject;
}

export type StoredEvent = Pick<
  typeof events.$inferSelect,
  'seq' | 'runId' | 'type' | 'payload' | 'createdAt'
>;

const columns = {
  seq: events.seq,
  runId: events.runId,
  type: events.type,
  payload: events.payload,
  createdAt: events.createdAt,
};

const inSession = (organizationId: string, sessionId: string) =>
  and(eq(events.organizationId, organizationId), eq(events.sessionId, sessionId));

export async function insertEvent(
  executor: Executor,
  organizationId: string,
  event: EventInsert,
): Promise<void> {
  await executor.insert(events).values({ organizationId, ...event });
}

export function selectEventsAfter(
  executor: Executor,
  organizationId: string,
  sessionId: string,
  after: number,
  limit: number,
): Promise<StoredEvent[]> {
  return executor
    .select(columns)
    .from(events)
    .where(and(inSession(organizationId, sessionId), gt(events.seq, after)))
    .orderBy(asc(events.seq))
    .limit(limit);
}

export async function selectLatestRunId(
  executor: Executor,
  organizationId: string,
  sessionId: string,
): Promise<string | null> {
  const [row] = await executor
    .select({ runId: events.runId })
    .from(events)
    .where(and(inSession(organizationId, sessionId), isNotNull(events.runId)))
    .orderBy(desc(events.seq))
    .limit(1);
  return row?.runId ?? null;
}

export function selectLatestRunEvents(
  executor: Executor,
  organizationId: string,
  sessionId: string,
  runId: string,
  types: readonly string[],
  limit: number,
): Promise<StoredEvent[]> {
  return executor
    .select(columns)
    .from(events)
    .where(
      and(
        inSession(organizationId, sessionId),
        eq(events.runId, runId),
        inArray(events.type, [...types]),
      ),
    )
    .orderBy(desc(events.seq))
    .limit(limit);
}

export async function selectLatestSnapshot(
  executor: Executor,
  organizationId: string,
  sessionId: string,
): Promise<StoredEvent | undefined> {
  const [row] = await executor
    .select(columns)
    .from(events)
    .where(and(inSession(organizationId, sessionId), eq(events.type, 'surface.snapshot')))
    .orderBy(desc(events.seq))
    .limit(1);
  return row;
}

export interface RunFactsRow {
  readonly id: string;
  readonly model: string;
  readonly errorCode: RunErrorCode | null;
  readonly lastSnapshotSeq: number | null;
}

/** What the runs say about who made their views, for snapshots stored without an origin. */
export function selectRunFacts(
  executor: Executor,
  organizationId: string,
  runIds: readonly string[],
): Promise<RunFactsRow[]> {
  const lastSnapshotSeq = sql<number | null>`(
    select max(${events.seq}) from ${events}
    where ${events.organizationId} = ${runs.organizationId}
      and ${events.runId} = ${runs.id}
      and ${events.type} = 'surface.snapshot'
  )`.mapWith((value: unknown) => (value === null ? null : Number(value)));
  return executor
    .select({ id: runs.id, model: runs.model, errorCode: runs.errorCode, lastSnapshotSeq })
    .from(runs)
    .where(and(eq(runs.organizationId, organizationId), inArray(runs.id, [...runIds])));
}
