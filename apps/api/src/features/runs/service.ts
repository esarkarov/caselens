import type { AgentRunner } from '@caselens/agent';
import {
  ACTIVE_RUN_STATUSES,
  CaseSummary,
  newId,
  type Message,
  type Principal,
  type RunBudgets,
  type RunErrorCode,
  type RunPhase,
  type RunStatus,
  type RunUsage,
} from '@caselens/contracts';
import type { Database, Executor } from '@caselens/db';
import type { Logger } from 'pino';
import { z } from 'zod';

import { AppError, conflict, notFound, serviceUnavailable } from '../../platform/errors';
import { parseInput } from '../../platform/http';
import type { AuditService } from '../audit';
import type { CaseDataSource, CasesService } from '../cases';
import type { DatasetsService } from '../datasets';
import type { EventsService } from '../events';
import type { OrganizationsService } from '../organizations';
import type { PolicyService } from '../policy';
import type { SessionsService } from '../sessions';
import type { SurfacesService } from '../surfaces';
import { startRunExecutor, type RunContext, type RunEnv, type RunExecutor } from './executor';
import { ERROR_MESSAGES, PHASE_LABELS } from './messages';
import {
  createRunsRepository,
  isUniqueViolation,
  type MessageRow,
  type RunRow,
} from './repository';

const ACTIVE_RUN_CONSTRAINT = 'runs_one_active_per_session_uq';
const CLIENT_MSG_CONSTRAINT = 'messages_session_client_msg_uq';
const REAP_BATCH = 50;
const SNAPSHOT_MESSAGES = 200;

const StartRunInput = z.strictObject({
  sessionId: z.string().min(1),
  content: z.string().trim().min(1).max(4000),
  clientMsgId: z.string().min(1).max(128),
  requestId: z.string().min(1),
});
export type StartRunInput = z.input<typeof StartRunInput>;

export interface RunSummary {
  readonly id: string;
  readonly sessionId: string;
  readonly status: RunStatus;
  readonly phase: RunPhase | null;
  readonly model: string;
  readonly policyVersionId: string | null;
  readonly budgets: RunBudgets;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costMicros: number | null;
  readonly errorCode: RunErrorCode | null;
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

export interface RunHandle {
  readonly run: RunSummary;
  readonly messageId: string;
  readonly duplicate: boolean;
  readonly done: Promise<RunSummary>;
}

export interface RunsDeps {
  readonly logger: Logger;
  readonly runner: AgentRunner;
  readonly sessions: Pick<SessionsService, 'getSessionForOrg' | 'inLockedTransaction'>;
  readonly cases: Pick<CasesService, 'getVisible'>;
  readonly organizations: Pick<OrganizationsService, 'getSettings'>;
  readonly policy: Pick<PolicyService, 'getActiveVersion' | 'searchClauses'>;
  readonly events: Pick<EventsService, 'appendServerEvent'>;
  readonly surfaces: Pick<SurfacesService, 'publishSurface' | 'patchSurface' | 'getCurrent'>;
  readonly datasets: Pick<DatasetsService, 'createDataset' | 'listForRun'>;
  readonly audit: Pick<AuditService, 'append'>;
  readonly caseData: Pick<CaseDataSource, 'forCase'>;
  readonly heartbeatIntervalMs: number;
  readonly staleAfterMs: number;
  readonly estimateCost?: (usage: RunUsage) => number | null;
  readonly now?: () => Date;
}

export function toRunSummary(row: RunRow): RunSummary {
  return {
    id: row.id,
    sessionId: row.sessionId,
    status: row.status,
    phase: row.phase,
    model: row.model,
    policyVersionId: row.policyVersionId,
    budgets: row.budgets,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    costMicros: row.costMicros,
    errorCode: row.errorCode,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

/** The innermost cause only: Drizzle's wrapper repeats the query's parameters in its message. */
function failureOf(error: unknown): { errorCode: string } | { errorMessage: string } {
  let cause = error;
  while (cause instanceof Error && cause.cause instanceof Error) cause = cause.cause;
  if (!(cause instanceof Error)) return { errorMessage: 'unknown error' };
  return 'code' in cause && typeof cause.code === 'string'
    ? { errorCode: cause.code }
    : { errorMessage: cause.message };
}

export function createRunsService(db: Database, deps: RunsDeps) {
  const repository = createRunsRepository();
  const now = deps.now ?? (() => new Date());
  const active = new Map<string, RunExecutor>();
  const admissions = new Set<Promise<unknown>>();
  let closing = false;
  let reaperTimer: NodeJS.Timeout | undefined;

  const env: RunEnv = {
    db,
    logger: deps.logger,
    runner: deps.runner,
    repository,
    sessions: deps.sessions,
    events: deps.events,
    surfaces: deps.surfaces,
    datasets: deps.datasets,
    policy: deps.policy,
    audit: deps.audit,
    caseData: deps.caseData,
    heartbeatIntervalMs: deps.heartbeatIntervalMs,
    ...(deps.estimateCost ? { estimateCost: deps.estimateCost } : {}),
    now,
  };

  const observed = (runId: string, done: Promise<RunSummary>): Promise<RunSummary> => {
    done.catch((err: unknown) => {
      deps.logger.error({ err, runId }, 'run did not settle cleanly');
    });
    return done;
  };

  /** A superseded executor must not drop the entry of the one that replaced it. */
  const release = (runId: string, executor: RunExecutor) => {
    if (active.get(runId) === executor) active.delete(runId);
  };

  /** The executor in this process, if it is the one that currently holds the run. */
  const holder = (run: RunRow): RunExecutor | undefined => {
    const executor = active.get(run.id);
    const isActive = (ACTIVE_RUN_STATUSES as readonly RunStatus[]).includes(run.status);
    return isActive && executor?.attempt === run.attempt ? executor : undefined;
  };

  const track = (runId: string, executor: RunExecutor): Promise<RunSummary> => {
    active.set(runId, executor);
    const done = executor.done
      .then((row) => {
        if (!row) throw notFound('Run');
        return toRunSummary(row);
      })
      .finally(() => {
        release(runId, executor);
      });
    return observed(runId, done);
  };

  const admit = <T>(work: () => Promise<T>): Promise<T> => {
    if (closing) return Promise.reject(serviceUnavailable('The server is shutting down'));
    const pending = work();
    const settled = pending.catch(() => undefined);
    admissions.add(settled);
    void settled.finally(() => {
      admissions.delete(settled);
    });
    return pending;
  };

  const loadVisibleRun = async (principal: Principal, runId: string) => {
    const run = await repository.find(db, principal.organizationId, runId);
    if (!run) throw notFound('Run');
    const session = await deps.sessions.getSessionForOrg(principal.organizationId, run.sessionId);
    try {
      const found = await deps.cases.getVisible(principal, session.caseId);
      return { run, caseId: session.caseId, summary: CaseSummary.parse(found) };
    } catch (error) {
      if (error instanceof AppError && error.code === 'not_found') throw notFound('Run');
      throw error;
    }
  };

  const duplicateHandle = (run: RunRow, message: MessageRow): RunHandle => {
    const local = active.get(run.id);
    const summary = toRunSummary(run);
    return {
      run: summary,
      messageId: message.id,
      duplicate: true,
      done: local
        ? observed(
            run.id,
            local.done.then((row) => (row ? toRunSummary(row) : summary)),
          )
        : Promise.resolve(summary),
    };
  };

  const findDuplicate = async (organizationId: string, sessionId: string, clientMsgId: string) => {
    const message = await repository.findMessageByClientId(
      db,
      organizationId,
      sessionId,
      clientMsgId,
    );
    if (!message?.runId) return undefined;
    const run = await repository.find(db, organizationId, message.runId);
    return run ? duplicateHandle(run, message) : undefined;
  };

  const runLog = (run: Pick<RunRow, 'id' | 'organizationId' | 'sessionId'>, requestId: string) =>
    deps.logger.child({
      requestId,
      runId: run.id,
      organizationId: run.organizationId,
      sessionId: run.sessionId,
    });

  /** The process reaper sweeps every organization; a caller may narrow it to one. */
  const reapStaleRuns = async (scope: { organizationId?: string } = {}): Promise<number> => {
    const cutoff = new Date(now().getTime() - deps.staleAfterMs);
    const stale = await repository.findStale(db, cutoff, REAP_BATCH, scope.organizationId);
    let reaped = 0;
    for (const candidate of stale) {
      try {
        let abandoned: RunExecutor | undefined;
        const interrupted = await deps.sessions.inLockedTransaction(
          candidate.organizationId,
          candidate.sessionId,
          async (tx) => {
            const row = await repository.markInterruptedIfStale(tx, candidate, cutoff);
            if (!row) return false;
            // Read under the session lock: a retry cannot have replaced the executor yet.
            abandoned = active.get(row.id);
            await deps.events.appendServerEvent(tx, {
              organizationId: row.organizationId,
              sessionId: row.sessionId,
              runId: row.id,
              type: 'run.error',
              payload: { runId: row.id, code: 'interrupted', message: ERROR_MESSAGES.interrupted },
            });
            await deps.audit.append(
              row.organizationId,
              {
                actorUserId: row.startedBy,
                type: 'run.ended',
                subjectType: 'run',
                subjectId: row.id,
                sessionId: row.sessionId,
                requestId: 'reaper',
                details: { status: 'interrupted', errorCode: 'interrupted', phase: row.phase },
              },
              tx,
            );
            return true;
          },
        );
        if (interrupted) {
          reaped += 1;
          runLog(candidate, 'reaper').warn('stale run marked interrupted');
          if (abandoned) {
            abandoned.stop({ kind: 'lost' });
            release(candidate.id, abandoned);
          }
        }
      } catch (error) {
        runLog(candidate, 'reaper').error(failureOf(error), 'stale run could not be reaped');
      }
    }
    return reaped;
  };

  const startRun = async (principal: Principal, rawInput: StartRunInput): Promise<RunHandle> => {
    const input = parseInput(StartRunInput, rawInput, 'body');
    const { organizationId } = principal;
    const session = await deps.sessions.getSessionForOrg(organizationId, input.sessionId);
    const found = await deps.cases.getVisible(principal, session.caseId);

    const earlier = await findDuplicate(organizationId, session.id, input.clientMsgId);
    if (earlier) return earlier;

    const settings = await deps.organizations.getSettings(organizationId);
    const policyVersion = await deps.policy.getActiveVersion(organizationId);
    const budgets: RunBudgets = {
      maxSteps: settings.runMaxSteps,
      maxToolCalls: settings.runMaxToolCalls,
      maxOutputTokens: settings.runMaxOutputTokens,
      timeoutMs: settings.runTimeoutMs,
      repairAttempts: settings.repairAttempts,
    };
    const runId = newId('run');
    const messageId = newId('message');
    const startedAt = now();

    try {
      await deps.sessions.inLockedTransaction(organizationId, session.id, async (tx) => {
        await repository.insertMessage(tx, organizationId, {
          id: messageId,
          sessionId: session.id,
          runId: null,
          authorUserId: principal.userId,
          role: 'user',
          content: input.content,
          clientMsgId: input.clientMsgId,
        });
        await repository.insertRun(tx, organizationId, {
          id: runId,
          sessionId: session.id,
          startedBy: principal.userId,
          model: deps.runner.model,
          policyVersionId: policyVersion?.id ?? null,
          budgets,
          now: startedAt,
        });
        await repository.setMessageRun(tx, organizationId, messageId, runId);
        await deps.events.appendServerEvent(tx, {
          organizationId,
          sessionId: session.id,
          runId,
          type: 'run.started',
          payload: { runId },
        });
        await deps.audit.append(
          organizationId,
          {
            actorUserId: principal.userId,
            type: 'run.started',
            subjectType: 'run',
            subjectId: runId,
            sessionId: session.id,
            requestId: input.requestId,
            details: { model: deps.runner.model, caseId: session.caseId },
          },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error, ACTIVE_RUN_CONSTRAINT)) {
        throw conflict('A run is already active for this session');
      }
      if (isUniqueViolation(error, CLIENT_MSG_CONSTRAINT)) {
        const concurrent = await findDuplicate(organizationId, session.id, input.clientMsgId);
        if (concurrent) return concurrent;
      }
      throw error;
    }

    const row = await repository.find(db, organizationId, runId);
    if (!row) throw notFound('Run');
    const context: RunContext = {
      organizationId,
      sessionId: session.id,
      caseId: session.caseId,
      runId,
      attempt: row.attempt,
      userId: principal.userId,
      requestId: input.requestId,
      caseSummary: CaseSummary.parse(found),
      userMessage: input.content,
      budgets,
      policyVersionId: policyVersion?.id ?? null,
      priorDatasets: [],
      baseUsage: { inputTokens: 0, outputTokens: 0 },
      log: runLog(row, input.requestId),
    };
    context.log.info('run started');
    const done = track(runId, startRunExecutor(env, context, { enterGathering: true }));
    return { run: toRunSummary(row), messageId, duplicate: false, done };
  };

  const retryRun = async (
    principal: Principal,
    runId: string,
    requestId: string,
  ): Promise<RunHandle> => {
    const { run, caseId, summary } = await loadVisibleRun(principal, runId);
    if (run.status !== 'interrupted') throw conflict('Only an interrupted run can be retried');

    const userMessage = await repository.findUserMessageForRun(db, run.organizationId, run.id);
    const priorDatasets = await deps.datasets.listForRun(run.organizationId, run.sessionId, run.id);

    let resumed: RunRow | undefined;
    try {
      resumed = await deps.sessions.inLockedTransaction(
        run.organizationId,
        run.sessionId,
        async (tx) => {
          const row = await repository.transition(tx, run.organizationId, run.id, {
            from: ['interrupted'],
            to: 'gathering',
            phase: 'gathering',
            now: now(),
            errorCode: null,
            finished: false,
            nextAttempt: true,
          });
          if (!row) return undefined;
          await deps.events.appendServerEvent(tx, {
            organizationId: run.organizationId,
            sessionId: run.sessionId,
            runId: run.id,
            type: 'run.phase',
            payload: { runId: run.id, phase: 'gathering', label: PHASE_LABELS.gathering },
          });
          await deps.audit.append(
            run.organizationId,
            {
              actorUserId: principal.userId,
              type: 'run.retried',
              subjectType: 'run',
              subjectId: run.id,
              sessionId: run.sessionId,
              requestId,
              details: { resumedFrom: run.phase },
            },
            tx,
          );
          return row;
        },
      );
    } catch (error) {
      if (isUniqueViolation(error, ACTIVE_RUN_CONSTRAINT)) {
        throw conflict('A run is already active for this session');
      }
      throw error;
    }
    if (!resumed) throw conflict('Only an interrupted run can be retried');

    const context: RunContext = {
      organizationId: run.organizationId,
      sessionId: run.sessionId,
      caseId,
      runId: run.id,
      attempt: resumed.attempt,
      userId: principal.userId,
      requestId,
      caseSummary: summary,
      userMessage: userMessage?.content ?? '',
      budgets: run.budgets,
      policyVersionId: run.policyVersionId,
      priorDatasets,
      baseUsage: { inputTokens: run.inputTokens, outputTokens: run.outputTokens },
      log: runLog(run, requestId),
    };
    context.log.info({ datasets: priorDatasets.length }, 'run retried');
    const done = track(run.id, startRunExecutor(env, context, { enterGathering: false }));
    return {
      run: toRunSummary(resumed),
      messageId: userMessage?.id ?? '',
      duplicate: false,
      done,
    };
  };

  return {
    startRun: (principal: Principal, input: StartRunInput): Promise<RunHandle> =>
      admit(() => startRun(principal, input)),

    async cancelRun(principal: Principal, runId: string, requestId: string): Promise<RunSummary> {
      const { run } = await loadVisibleRun(principal, runId);
      const local = holder(run);
      if (local) {
        runLog(run, requestId).info('cancelling run');
        local.stop({ kind: 'cancelled' });
        const row = await local.done;
        if (!row) throw notFound('Run');
        if (row.status !== 'cancelled')
          throw conflict('The run ended before it could be cancelled');
        return toRunSummary(row);
      }

      const cancelled = await deps.sessions.inLockedTransaction(
        run.organizationId,
        run.sessionId,
        async (tx) => {
          const row = await repository.transition(tx, run.organizationId, run.id, {
            from: [...ACTIVE_RUN_STATUSES, 'interrupted'],
            to: 'cancelled',
            now: now(),
            errorCode: null,
            finished: true,
          });
          if (!row) return undefined;
          await deps.events.appendServerEvent(tx, {
            organizationId: run.organizationId,
            sessionId: run.sessionId,
            runId: run.id,
            type: 'run.cancelled',
            payload: { runId: run.id },
          });
          await deps.audit.append(
            run.organizationId,
            {
              actorUserId: principal.userId,
              type: 'run.ended',
              subjectType: 'run',
              subjectId: run.id,
              sessionId: run.sessionId,
              requestId,
              details: { status: 'cancelled', errorCode: null },
            },
            tx,
          );
          return row;
        },
      );
      if (!cancelled) throw conflict('Only an active or interrupted run can be cancelled');
      return toRunSummary(cancelled);
    },

    retryRun: (principal: Principal, runId: string, requestId: string): Promise<RunHandle> =>
      admit(() => retryRun(principal, runId, requestId)),

    reapStaleRuns,

    startReaper(intervalMs: number): void {
      if (reaperTimer) return;
      const tick = () => {
        reapStaleRuns().catch((err: unknown) => {
          deps.logger.error({ err }, 'run reaper failed');
        });
      };
      tick();
      reaperTimer = setInterval(tick, intervalMs);
    },

    async shutdown(graceMs: number): Promise<void> {
      closing = true;
      if (reaperTimer) clearInterval(reaperTimer);
      reaperTimer = undefined;
      let timer: NodeJS.Timeout | undefined;
      const timedOut = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, graceMs);
      });
      try {
        await Promise.race([Promise.allSettled([...admissions]), timedOut]);
        const executors = [...active.values()];
        for (const executor of executors) executor.stop({ kind: 'shutdown' });
        await Promise.race([Promise.allSettled(executors.map((e) => e.done)), timedOut]);
      } finally {
        clearTimeout(timer);
      }
    },

    async getRun(organizationId: string, runId: string): Promise<RunSummary | null> {
      const row = await repository.find(db, organizationId, runId);
      return row ? toRunSummary(row) : null;
    },

    async readCurrentRun(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      latestRunId: string | null,
    ): Promise<RunSummary | null> {
      const row =
        (await repository.findActive(executor, organizationId, sessionId)) ??
        (latestRunId === null
          ? undefined
          : await repository.find(executor, organizationId, latestRunId));
      return row ? toRunSummary(row) : null;
    },

    async listMessages(
      executor: Executor,
      organizationId: string,
      sessionId: string,
    ): Promise<Message[]> {
      const rows = await repository.findRecentMessages(
        executor,
        organizationId,
        sessionId,
        SNAPSHOT_MESSAGES,
      );
      return rows.map((row) => ({
        id: row.id,
        runId: row.runId,
        role: row.role,
        content: row.content,
        createdAt: row.createdAt.toISOString(),
      }));
    },

    readStreamState(organizationId: string, sessionId: string) {
      return repository.findStreamState(db, organizationId, sessionId);
    },

    activeRunCount: () => active.size,
  };
}

export type RunsService = ReturnType<typeof createRunsService>;
