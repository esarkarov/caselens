import {
  ACTIVE_RUN_STATUSES,
  type JsonObject,
  type MessageRole,
  type RunErrorCode,
  type RunPhase,
  type RunStatus,
} from '@caselens/contracts';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  lt,
  messages,
  or,
  RUN_CAP_DEFAULTS,
  runs,
  sessions,
  sql,
  toolExecutions,
  type Executor,
  type Transaction,
} from '@caselens/db';

import type { ActiveSpend, AttemptBudgets } from './caps';

export type RunRow = typeof runs.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;

export interface RunInsert {
  id: string;
  sessionId: string;
  startedBy: string;
  model: string;
  policyVersionId: string | null;
  budgets: AttemptBudgets;
  now: Date;
}

export interface MonthSpend {
  readonly endedCostMicros: bigint;
  readonly uncosted: number;
  readonly active: readonly ActiveSpend[];
}

export interface RunTransition {
  from: readonly RunStatus[];
  to: RunStatus;
  now: Date;
  phase?: RunPhase;
  inputTokens?: number;
  outputTokens?: number;
  costMicros?: number | null;
  errorCode?: RunErrorCode | null;
  finished?: boolean;
  /** Fences off whichever executor drove the run before. */
  nextAttempt?: boolean;
}

export function createRunsRepository() {
  const scoped = (organizationId: string, runId: string) =>
    and(eq(runs.organizationId, organizationId), eq(runs.id, runId));

  /** The run is still active and nothing has retried it since this attempt began. */
  const heldBy = (organizationId: string, runId: string, attempt: number) =>
    and(
      scoped(organizationId, runId),
      eq(runs.attempt, attempt),
      inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
    );

  return {
    async insertRun(executor: Executor, organizationId: string, run: RunInsert): Promise<void> {
      const { now, ...values } = run;
      await executor.insert(runs).values({
        ...values,
        organizationId,
        status: 'queued',
        heartbeatAt: now,
        startedAt: now,
      });
    },

    /**
     * Serializes the cap check of every run start in one organization until the transaction ends.
     * Taken after the session lock and before any order lock (ADR 0011 amendment of 2026-12-22).
     * The key is not JSON, so it never equals an audit dedupe key of the same `bigint` space.
     */
    async lockOrganizationRunStarts(tx: Transaction, organizationId: string): Promise<void> {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`run starts ${organizationId}`}, 0))`,
      );
    },

    /** Runs started in `[from, to)`, whatever became of them. */
    async countStarted(
      executor: Executor,
      organizationId: string,
      from: Date,
      to: Date,
    ): Promise<number> {
      const [row] = await executor
        .select({ started: sql<string>`count(*)::text` })
        .from(runs)
        .where(
          and(
            eq(runs.organizationId, organizationId),
            gte(runs.startedAt, from),
            lt(runs.startedAt, to),
          ),
        );
      return Number(row?.started ?? 0);
    },

    /**
     * The recorded cost of the ended runs started in `[from, to)`, exact, how many of them have
     * none, and every active run whenever it started. One statement: a run takes no organization
     * lock when it ends, and between two reads it could be missing from both.
     */
    async readSpend(
      executor: Executor,
      organizationId: string,
      from: Date,
      to: Date,
    ): Promise<MonthSpend> {
      const isActive = inArray(runs.status, [...ACTIVE_RUN_STATUSES]);
      const rows = await executor
        .select({
          activeRunId: sql<string | null>`case when ${isActive} then ${runs.id} end`,
          costMicros: sql<string>`coalesce(sum(${runs.costMicros}), 0)::text`,
          uncosted: sql<string>`(count(*) - count(${runs.costMicros}))::text`,
          attempt: sql<number>`max(${runs.attempt})`,
          maxInputTokens: sql<number | null>`max((${runs.budgets} ->> 'maxInputTokens')::int)`,
          maxOutputTokens: sql<number>`max((${runs.budgets} ->> 'maxOutputTokens')::int)`,
        })
        .from(runs)
        .where(
          and(
            eq(runs.organizationId, organizationId),
            or(isActive, and(gte(runs.startedAt, from), lt(runs.startedAt, to))),
          ),
        )
        .groupBy(sql`1`);
      const ended = rows.find((row) => row.activeRunId === null);
      return {
        endedCostMicros: BigInt(ended?.costMicros ?? '0'),
        uncosted: Number(ended?.uncosted ?? 0),
        active: rows
          .filter((row) => row.activeRunId !== null)
          .map((row) => ({
            attempt: row.attempt,
            costMicros: BigInt(row.costMicros),
            maxInputTokens: row.maxInputTokens ?? RUN_CAP_DEFAULTS.runMaxInputTokens,
            maxOutputTokens: row.maxOutputTokens,
          })),
      };
    },

    async find(
      executor: Executor,
      organizationId: string,
      runId: string,
    ): Promise<RunRow | undefined> {
      const [row] = await executor.select().from(runs).where(scoped(organizationId, runId));
      return row;
    },

    async findActive(
      executor: Executor,
      organizationId: string,
      sessionId: string,
    ): Promise<RunRow | undefined> {
      const [row] = await executor
        .select()
        .from(runs)
        .where(
          and(
            eq(runs.organizationId, organizationId),
            eq(runs.sessionId, sessionId),
            inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
          ),
        )
        .limit(1);
      return row;
    },

    async findStreamState(executor: Executor, organizationId: string, sessionId: string) {
      const [row] = await executor
        .select({ status: sessions.status, lastSeq: sessions.lastSeq, activeRunId: runs.id })
        .from(sessions)
        .leftJoin(
          runs,
          and(
            eq(runs.organizationId, sessions.organizationId),
            eq(runs.sessionId, sessions.id),
            inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
          ),
        )
        .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)))
        .limit(1);
      return row;
    },

    async findRecentMessages(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      limit: number,
    ): Promise<MessageRow[]> {
      const rows = await executor
        .select()
        .from(messages)
        .where(and(eq(messages.organizationId, organizationId), eq(messages.sessionId, sessionId)))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(limit);
      return rows.reverse();
    },

    async transition(
      executor: Executor,
      organizationId: string,
      runId: string,
      change: RunTransition,
    ): Promise<RunRow | undefined> {
      const [row] = await executor
        .update(runs)
        .set({
          status: change.to,
          heartbeatAt: change.now,
          ...(change.nextAttempt === true ? { attempt: sql`${runs.attempt} + 1` } : {}),
          ...(change.phase === undefined ? {} : { phase: change.phase }),
          ...(change.inputTokens === undefined ? {} : { inputTokens: change.inputTokens }),
          ...(change.outputTokens === undefined ? {} : { outputTokens: change.outputTokens }),
          ...(change.costMicros === undefined ? {} : { costMicros: change.costMicros }),
          ...(change.errorCode === undefined ? {} : { errorCode: change.errorCode }),
          ...(change.finished === true ? { finishedAt: change.now } : {}),
          ...(change.finished === false ? { finishedAt: null } : {}),
        })
        .where(and(scoped(organizationId, runId), inArray(runs.status, [...change.from])))
        .returning();
      return row;
    },

    async recordUsage(
      executor: Executor,
      organizationId: string,
      runId: string,
      attempt: number,
      usage: Pick<RunTransition, 'inputTokens' | 'outputTokens' | 'costMicros'>,
    ): Promise<boolean> {
      const updated = await executor
        .update(runs)
        .set({
          ...(usage.inputTokens === undefined ? {} : { inputTokens: usage.inputTokens }),
          ...(usage.outputTokens === undefined ? {} : { outputTokens: usage.outputTokens }),
          ...(usage.costMicros === undefined ? {} : { costMicros: usage.costMicros }),
        })
        .where(heldBy(organizationId, runId, attempt))
        .returning({ id: runs.id });
      return updated.length > 0;
    },

    async isHeldBy(
      executor: Executor,
      organizationId: string,
      runId: string,
      attempt: number,
    ): Promise<boolean> {
      const found = await executor
        .select({ id: runs.id })
        .from(runs)
        .where(heldBy(organizationId, runId, attempt));
      return found.length > 0;
    },

    async touchHeartbeat(
      executor: Executor,
      organizationId: string,
      runId: string,
      attempt: number,
      now: Date,
    ): Promise<boolean> {
      const updated = await executor
        .update(runs)
        .set({ heartbeatAt: now })
        .where(heldBy(organizationId, runId, attempt))
        .returning({ id: runs.id });
      return updated.length > 0;
    },

    findStale(
      executor: Executor,
      cutoff: Date,
      limit: number,
      organizationId?: string,
    ): Promise<RunRow[]> {
      return executor
        .select()
        .from(runs)
        .where(
          and(
            inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
            lt(runs.heartbeatAt, cutoff),
            organizationId === undefined ? undefined : eq(runs.organizationId, organizationId),
          ),
        )
        .orderBy(asc(runs.heartbeatAt))
        .limit(limit);
    },

    async markInterruptedIfStale(
      executor: Executor,
      run: Pick<RunRow, 'id' | 'organizationId'>,
      cutoff: Date,
    ): Promise<RunRow | undefined> {
      const [row] = await executor
        .update(runs)
        .set({ status: 'interrupted', errorCode: 'interrupted' })
        .where(
          and(
            scoped(run.organizationId, run.id),
            inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
            lt(runs.heartbeatAt, cutoff),
          ),
        )
        .returning();
      return row;
    },

    async insertMessage(
      executor: Executor,
      organizationId: string,
      message: {
        id: string;
        sessionId: string;
        runId: string | null;
        authorUserId: string | null;
        role: MessageRole;
        content: string;
        clientMsgId: string | null;
        interaction: JsonObject | null;
      },
    ): Promise<void> {
      await executor.insert(messages).values({ ...message, organizationId });
    },

    async setMessageRun(
      executor: Executor,
      organizationId: string,
      messageId: string,
      runId: string,
    ): Promise<void> {
      await executor
        .update(messages)
        .set({ runId })
        .where(and(eq(messages.organizationId, organizationId), eq(messages.id, messageId)));
    },

    async findMessageByClientId(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      clientMsgId: string,
    ): Promise<MessageRow | undefined> {
      const [row] = await executor
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.organizationId, organizationId),
            eq(messages.sessionId, sessionId),
            eq(messages.clientMsgId, clientMsgId),
          ),
        );
      return row;
    },

    async findUserMessageForRun(
      executor: Executor,
      organizationId: string,
      runId: string,
    ): Promise<MessageRow | undefined> {
      const [row] = await executor
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.organizationId, organizationId),
            eq(messages.runId, runId),
            eq(messages.role, 'user'),
          ),
        )
        .limit(1);
      return row;
    },

    async insertToolExecution(
      executor: Executor,
      organizationId: string,
      execution: {
        id: string;
        runId: string;
        toolCallId: string;
        toolName: string;
        argsHash: string;
        argsSummary: JsonObject;
        status: 'ok' | 'error';
        datasetId: string | null;
        errorCode: string | null;
        durationMs: number;
      },
    ): Promise<void> {
      await executor.insert(toolExecutions).values({ ...execution, organizationId });
    },
  };
}
