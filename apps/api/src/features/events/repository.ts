import type { JsonObject } from '@caselens/contracts';
import { and, asc, desc, eq, events, gt, inArray, isNotNull, type Executor } from '@caselens/db';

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
