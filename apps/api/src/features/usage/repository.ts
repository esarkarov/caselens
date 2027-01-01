import { FAKE_MODEL } from '@caselens/agent';
import { and, eq, gte, lt, runs, sql, user, type Executor, type SQL } from '@caselens/db';

export interface UsageFilter {
  /** Inclusive. */
  readonly from: Date;
  /** Exclusive. */
  readonly to: Date;
  /** Only the runs this person started. */
  readonly startedBy?: string | undefined;
  readonly limit: number;
}

/** Sums as text, because Postgres answers `sum` of `bigint` with `numeric`. */
export interface StoredUsageRow {
  readonly userId: string;
  readonly name: string;
  readonly day: string;
  readonly runs: string;
  readonly inputTokens: string;
  readonly outputTokens: string;
  readonly costMicros: string | null;
  readonly costedRuns: string;
  readonly testRuns: string;
}

/**
 * Surely a run that called no model and cost nothing. A retry keeps the model name of the first
 * attempt but may run on a real model, so a retried run is none. Nor is one with a cost: fake runs
 * were priced before December 2026.
 */
const isTestRun = sql`${runs.model} = ${FAKE_MODEL} and ${runs.attempt} = 1 and coalesce(${runs.costMicros}, 0) = 0`;

/** One row per person and UTC day of the start of a run, oldest day first. */
export function selectUsageRows(
  executor: Executor,
  organizationId: string,
  filter: UsageFilter,
): Promise<StoredUsageRow[]> {
  const day = sql<string>`to_char(${runs.startedAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  const conditions: SQL[] = [
    eq(runs.organizationId, organizationId),
    gte(runs.startedAt, filter.from),
    lt(runs.startedAt, filter.to),
  ];
  if (filter.startedBy !== undefined) conditions.push(eq(runs.startedBy, filter.startedBy));
  return executor
    .select({
      userId: runs.startedBy,
      name: user.name,
      day,
      runs: sql<string>`count(*)::text`,
      inputTokens: sql<string>`sum(${runs.inputTokens})::text`,
      outputTokens: sql<string>`sum(${runs.outputTokens})::text`,
      costMicros: sql<string | null>`sum(${runs.costMicros})::text`,
      costedRuns: sql<string>`count(${runs.costMicros})::text`,
      testRuns: sql<string>`(count(*) filter (where ${isTestRun}))::text`,
    })
    .from(runs)
    .innerJoin(user, eq(user.id, runs.startedBy))
    .where(and(...conditions))
    .groupBy(runs.startedBy, user.name, day)
    .orderBy(day, user.name, runs.startedBy)
    .limit(filter.limit);
}
