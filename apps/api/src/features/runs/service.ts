import type { AgentRunner, DataBlock } from '@caselens/agent';
import { getElement } from '@caselens/catalog';
import {
  ACTIVE_RUN_STATUSES,
  CaseSummary,
  newId,
  type Case,
  type Interaction,
  type JsonObject,
  type Message,
  type Principal,
  type Run,
  type RunStatus,
  type RunUsage,
} from '@caselens/contracts';
import { isUniqueViolation, type Database, type Executor, type Transaction } from '@caselens/db';
import type { Logger } from 'pino';
import { z } from 'zod';

import {
  AppError,
  conflict,
  notFound,
  serviceUnavailable,
  validationFailed,
} from '../../platform/errors';
import { canonicalJson } from '../../platform/hashing';
import {
  addLogFields,
  createRefusalLog,
  describeFailure,
  withLogFields,
  type LogFields,
} from '../../platform/logging';
import { createSweep } from '../../platform/sweep';
import type { ActionsService, DecisionNote } from '../actions';
import type { AuditService } from '../audit';
import type { CaseDataSource, CasesService } from '../cases';
import type { DatasetsService } from '../datasets';
import type { EventsService } from '../events';
import type { OrganizationsService } from '../organizations';
import type { PolicyService } from '../policy';
import type { Session, SessionsService } from '../sessions';
import type { SurfacesService } from '../surfaces';
import {
  OtherRunsActiveError,
  RunCapReachedError,
  reservedCost,
  spendRefusal,
  utcDay,
  utcMonth,
  withInputBudget,
  worstCaseUsage,
  type AttemptBudgets,
} from './caps';
import { startRunExecutor, type RunContext, type RunEnv, type RunExecutor } from './executor';
import { readInteraction, type StoredInteraction } from './interactions';
import { ERROR_MESSAGES, PHASE_LABELS } from './messages';
import { createRunsRepository, type MessageRow, type RunRow } from './repository';

const ACTIVE_RUN_CONSTRAINT = 'runs_one_active_per_session_uq';
const CLIENT_MSG_CONSTRAINT = 'messages_session_client_msg_uq';
const ACTIVE_RUN_MESSAGE = 'A run is already active for this session';
const REAP_BATCH = 50;
const SNAPSHOT_MESSAGES = 200;
const UNKNOWN_COST_MESSAGE =
  'Runs cannot start: the server cannot count what a run costs. An operator must set the model prices.';

const StartRunInput = z.strictObject({
  sessionId: z.string().min(1),
  content: z.string().trim().min(1).max(4000),
  clientMsgId: z.string().min(1).max(128),
  requestId: z.string().min(1),
});
export type StartRunInput = z.input<typeof StartRunInput>;

export type RunSummary = Readonly<
  Run &
    Pick<
      RunRow,
      'model' | 'policyVersionId' | 'budgets' | 'inputTokens' | 'outputTokens' | 'costMicros'
    >
>;

interface Admission {
  readonly how: Exclude<RunStartKind, 'retry'>;
  readonly content: string;
  readonly clientMsgId: string;
  readonly requestId: string;
  readonly interaction: StoredInteraction | null;
  /** Writes under the session lock once no run is active, in the run's own transaction. */
  readonly beforeRun?: (tx: Transaction) => Promise<void>;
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
  readonly actions: Pick<
    ActionsService,
    'findOwnPendingRequest' | 'rejectOwnRequest' | 'listRecentDecisions' | 'readHistory'
  >;
  readonly cases: Pick<CasesService, 'getVisible'>;
  readonly organizations: Pick<
    OrganizationsService,
    'getSettings' | 'getRunCaps' | 'getRunMaxInputTokens'
  >;
  readonly policy: Pick<PolicyService, 'getActiveVersion' | 'searchClauses'>;
  readonly events: Pick<EventsService, 'appendServerEvent'>;
  readonly surfaces: Pick<SurfacesService, 'publishSurface' | 'patchSurface' | 'getCurrent'>;
  readonly datasets: Pick<DatasetsService, 'createDataset' | 'listForRun'>;
  readonly audit: Pick<AuditService, 'append'>;
  readonly caseData: Pick<CaseDataSource, 'forCase'>;
  readonly heartbeatIntervalMs: number;
  readonly staleAfterMs: number;
  readonly estimateCost?: (usage: RunUsage) => number | null;
  /** The kill switch: every run publishes the template fallback and calls no model. */
  readonly modelCallsOff?: boolean;
  /** The model's prices are not set, so a run's cost could not be counted: no run starts. */
  readonly costUnknown?: boolean;
  readonly now?: () => Date;
}

export type RunStartKind = 'message' | 'interaction' | 'retry';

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

export function createRunsService(db: Database, deps: RunsDeps) {
  const repository = createRunsRepository();
  const now = deps.now ?? (() => new Date());
  const active = new Map<string, RunExecutor>();
  const admissions = new Set<Promise<unknown>>();
  let closing = false;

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
    modelCallsOff: deps.modelCallsOff === true,
    now,
  };
  const refusals = createRefusalLog();

  /**
   * Refuses a start the model's cost could not be counted for, before anything is stored. The
   * kill switch calls no model, so it needs no prices.
   */
  const requireKnownCost = (
    organizationId: string,
    how: RunStartKind,
    requestId: string,
    userId: string,
  ) => {
    if (deps.costUnknown !== true || deps.modelCallsOff === true) return;
    refusals(
      deps.logger,
      { requestId, organizationId, userId, start: how, reason: 'prices_not_set' },
      'run start refused: AGENT_RUNNER=sdk has no AGENT_PRICE_* set, so its cost is unknown',
    );
    throw serviceUnavailable(UNKNOWN_COST_MESSAGE, 'prices_not_set');
  };

  /** Zero for the fake runner, whose tokens cost nothing, and with the kill switch on. */
  const worstCaseCost = (budgets: Parameters<typeof worstCaseUsage>[0]): bigint =>
    deps.modelCallsOff === true ? 0n : BigInt(deps.estimateCost?.(worstCaseUsage(budgets)) ?? 0);

  /**
   * The organization's caps, under its lock and after the session lock, in the transaction that
   * starts the run (ADR 0014, D9). Every active run counts with the most it can still cost, and
   * the new attempt must fit beside them. A refusal throws, so the transaction stores nothing.
   */
  const checkCaps = async (
    tx: Transaction,
    principal: Principal,
    sessionId: string,
    how: RunStartKind,
    requestId: string,
    budgets: AttemptBudgets,
  ): Promise<{ readonly uncostedRuns: number }> => {
    const { organizationId } = principal;
    await repository.lockOrganizationRunStarts(tx, organizationId);
    const caps = await deps.organizations.getRunCaps(organizationId, tx);
    const at = now();
    const day = utcDay(at);
    const month = utcMonth(at);
    const started = await repository.countStarted(tx, organizationId, day.start, day.end);
    const spent = await repository.readSpend(tx, organizationId, month.start, month.end);
    const reserved = spent.active.reduce(
      (total, run) => total + reservedCost(run, worstCaseCost(run)),
      0n,
    );
    const spend = spendRefusal({
      recorded: spent.active.reduce((total, run) => total + run.costMicros, spent.endedCostMicros),
      committed: spent.endedCostMicros + reserved,
      attempt: worstCaseCost(budgets),
      ceiling: BigInt(caps.monthlySpendCeilingMicros),
    });
    const refused =
      started >= caps.dailyRunCap
        ? new RunCapReachedError('daily_runs', day, at)
        : spend === 'monthly_spend'
          ? new RunCapReachedError('monthly_spend', month, at)
          : spend === 'other_runs_active'
            ? new OtherRunsActiveError()
            : null;
    if (refused) {
      refusals(
        deps.logger,
        {
          requestId,
          organizationId,
          userId: principal.userId,
          sessionId,
          start: how,
          cap: refused.cap,
          ...(refused.reason === undefined ? {} : { reason: refused.reason }),
          retryAfterSeconds: refused.retryAfterSeconds,
          ...(reserved > 0n ? { reservingRuns: spent.active.length } : {}),
          ...(spent.uncosted > 0 ? { uncostedRuns: spent.uncosted } : {}),
        },
        'run start refused: an organization cap is reached',
      );
      throw refused;
    }
    return { uncostedRuns: spent.uncosted };
  };

  const observed = (runId: string, done: Promise<RunSummary>): Promise<RunSummary> => {
    done.catch((err: unknown) => {
      deps.logger.error({ ...describeFailure(err), runId }, 'run did not settle cleanly');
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
      addLogFields({ sessionId: session.id, runId: run.id });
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

  const runFields = (run: Pick<RunRow, 'id' | 'organizationId' | 'sessionId'>): LogFields => ({
    runId: run.id,
    organizationId: run.organizationId,
    sessionId: run.sessionId,
  });

  /** Starts the executor outside the request's log scope: a run outlives its request. */
  const drive = (
    row: RunRow,
    context: Omit<RunContext, 'log'>,
    options: Parameters<typeof startRunExecutor>[2],
    started: (log: Logger) => void,
  ): Promise<RunSummary> => {
    addLogFields({ runId: row.id });
    const fields: LogFields = { requestId: context.requestId, ...runFields(row) };
    return withLogFields(fields, () => {
      const log = deps.logger.child(fields);
      started(log);
      return track(row.id, startRunExecutor(env, { ...context, log }, options));
    });
  };

  const reap = async (organizationId?: string, isStopping = () => false): Promise<number> => {
    const cutoff = new Date(now().getTime() - deps.staleAfterMs);
    const stale = await repository.findStale(db, cutoff, REAP_BATCH, organizationId);
    let reaped = 0;
    for (const candidate of stale) {
      if (isStopping()) break;
      const log = deps.logger.child(runFields(candidate));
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
                actorUserId: null,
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
          log.warn('stale run marked interrupted');
          if (abandoned) {
            abandoned.stop({ kind: 'lost' });
            release(candidate.id, abandoned);
          }
        }
      } catch (error) {
        log.error(describeFailure(error), 'stale run could not be reaped');
      }
    }
    return reaped;
  };

  /** Every organization: the process reaper only (ADR 0007 amendment). */
  const reapAll = (isStopping?: () => boolean): Promise<number> => reap(undefined, isStopping);

  const reaper = createSweep({
    component: 'run-reaper',
    pass: reapAll,
    onError: (error) => {
      deps.logger.error(describeFailure(error), 'run reaper failed');
    },
  });

  const blocksFor = (
    interaction: JsonObject | null,
    notes: readonly DecisionNote[],
    history: string | null,
  ): DataBlock[] => [
    ...(interaction === null
      ? []
      : [{ name: 'interaction' as const, data: canonicalJson(interaction) }]),
    ...notes.map((note) => ({ name: 'decision_note' as const, data: canonicalJson(note) })),
    // Last, so that a block over the limit of the message could only ever be this one.
    ...(history === null ? [] : [{ name: 'action_history' as const, data: history }]),
  ];

  /** Admits a run for a message or an interaction: one locked transaction, then the executor. */
  const launch = async (
    principal: Principal,
    session: Session,
    found: Case,
    admission: Admission,
  ): Promise<RunHandle> => {
    const { organizationId } = principal;
    const settings = await deps.organizations.getSettings(organizationId);
    const policyVersion = await deps.policy.getActiveVersion(organizationId);
    const maxInputTokens = await deps.organizations.getRunMaxInputTokens(organizationId);
    const budgets: AttemptBudgets = {
      maxSteps: settings.runMaxSteps,
      maxToolCalls: settings.runMaxToolCalls,
      maxInputTokens,
      maxOutputTokens: settings.runMaxOutputTokens,
      timeoutMs: settings.runTimeoutMs,
      repairAttempts: settings.repairAttempts,
    };
    const runId = newId('run');
    const messageId = newId('message');
    requireKnownCost(organizationId, admission.how, admission.requestId, principal.userId);

    let admitted: { readonly uncostedRuns: number } | 'replay';
    try {
      admitted = await deps.sessions.inLockedTransaction(organizationId, session.id, async (tx) => {
        const stored = await repository.findMessageByClientId(
          tx,
          organizationId,
          session.id,
          admission.clientMsgId,
        );
        if (stored) return 'replay' as const;
        const checked = await checkCaps(
          tx,
          principal,
          session.id,
          admission.how,
          admission.requestId,
          budgets,
        );
        const startedAt = now();
        if (admission.beforeRun) {
          if (await repository.findActive(tx, organizationId, session.id)) {
            throw conflict(ACTIVE_RUN_MESSAGE);
          }
          await admission.beforeRun(tx);
        }
        await repository.insertMessage(tx, organizationId, {
          id: messageId,
          sessionId: session.id,
          runId: null,
          authorUserId: principal.userId,
          role: 'user',
          content: admission.content,
          clientMsgId: admission.clientMsgId,
          interaction: admission.interaction,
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
            requestId: admission.requestId,
            details: { model: deps.runner.model, caseId: session.caseId },
          },
          tx,
        );
        return checked;
      });
    } catch (error) {
      if (isUniqueViolation(error, ACTIVE_RUN_CONSTRAINT)) throw conflict(ACTIVE_RUN_MESSAGE);
      if (isUniqueViolation(error, CLIENT_MSG_CONSTRAINT)) {
        const concurrent = await findDuplicate(organizationId, session.id, admission.clientMsgId);
        if (concurrent) return concurrent;
      }
      throw error;
    }
    if (admitted === 'replay') {
      const replayed = await findDuplicate(organizationId, session.id, admission.clientMsgId);
      if (!replayed) throw conflict(ACTIVE_RUN_MESSAGE);
      return replayed;
    }

    const row = await repository.find(db, organizationId, runId);
    if (!row) throw notFound('Run');
    const notes = await deps.actions.listRecentDecisions(organizationId, session.id);
    const history = await deps.actions.readHistory(organizationId, session.id);
    const context: Omit<RunContext, 'log'> = {
      organizationId,
      sessionId: session.id,
      caseId: session.caseId,
      runId,
      attempt: row.attempt,
      userId: principal.userId,
      requestId: admission.requestId,
      caseSummary: CaseSummary.parse(found),
      userMessage: admission.content,
      dataBlocks: blocksFor(admission.interaction, notes, history),
      budgets,
      policyVersionId: policyVersion?.id ?? null,
      priorDatasets: [],
      baseUsage: { inputTokens: 0, outputTokens: 0 },
    };
    const { uncostedRuns } = admitted;
    const done = drive(row, context, { enterGathering: true }, (log) => {
      log.info(uncostedRuns > 0 ? { uncostedRunsThisMonth: uncostedRuns } : {}, 'run started');
    });
    return { run: toRunSummary(row), messageId, duplicate: false, done };
  };

  const startRun = async (principal: Principal, rawInput: StartRunInput): Promise<RunHandle> => {
    const input = StartRunInput.parse(rawInput);
    const { organizationId } = principal;
    const session = await deps.sessions.getSessionForOrg(organizationId, input.sessionId);
    const found = await deps.cases.getVisible(principal, session.caseId);

    const earlier = await findDuplicate(organizationId, session.id, input.clientMsgId);
    if (earlier) return earlier;

    return launch(principal, session, found, {
      how: 'message',
      content: input.content,
      clientMsgId: input.clientMsgId,
      requestId: input.requestId,
      interaction: null,
    });
  };

  /**
   * An agent-routed interaction on the stored surface (ADR 0013, S5). Its values are stored apart
   * from the message text and reach the model only in a labeled data block. A card's reject is the
   * requester withdrawing their pending request: saved with the feedback run, or not at all.
   */
  const startInteraction = async (
    principal: Principal,
    input: { sessionId: string; interaction: Interaction; requestId: string },
  ): Promise<RunHandle> => {
    const { organizationId } = principal;
    const request = input.interaction;
    const session = await deps.sessions.getSessionForOrg(organizationId, input.sessionId);
    const found = await deps.cases.getVisible(principal, session.caseId);

    const earlier = await findDuplicate(organizationId, session.id, request.clientEventId);
    if (earlier) return earlier;

    const surface = await deps.surfaces.getCurrent(organizationId, session.id);
    if (!surface || surface.surfaceId !== request.surfaceId) throw notFound('Surface');
    if (surface.rev !== request.rev) throw conflict('The surface has changed');
    const element = getElement(surface, request.elementId);
    if (!element) throw notFound('Element');
    const read = readInteraction(element, request);
    if (!read.ok) throw validationFailed('Invalid request body', read.issues);

    const { rejected } = read;
    let beforeRun: Admission['beforeRun'];
    if (rejected) {
      if (found.status === 'closed') {
        deps.logger.info(
          { requestId: input.requestId, organizationId, sessionId: session.id },
          'requester reject refused: the case is closed',
        );
        throw conflict('The case is closed');
      }
      const actionRecordId = await deps.actions.findOwnPendingRequest(principal, {
        sessionId: session.id,
        actionId: rejected.actionId,
        args: rejected.args,
        requestId: input.requestId,
      });
      beforeRun = async (tx) => {
        await deps.actions.rejectOwnRequest(tx, principal, {
          sessionId: session.id,
          actionRecordId,
          reason: rejected.reason,
          requestId: input.requestId,
        });
      };
    }

    return launch(principal, session, found, {
      how: 'interaction',
      content: read.content,
      clientMsgId: request.clientEventId,
      requestId: input.requestId,
      interaction: read.interaction,
      ...(beforeRun ? { beforeRun } : {}),
    });
  };

  const retryRun = async (
    principal: Principal,
    runId: string,
    requestId: string,
  ): Promise<RunHandle> => {
    const { run, caseId, summary } = await loadVisibleRun(principal, runId);
    if (run.status !== 'interrupted') throw conflict('Only an interrupted run can be retried');

    const userMessage = await repository.findUserMessageForRun(db, run.organizationId, run.id);
    const notes = await deps.actions.listRecentDecisions(run.organizationId, run.sessionId);
    const history = await deps.actions.readHistory(run.organizationId, run.sessionId);
    const priorDatasets = await deps.datasets.listForRun(run.organizationId, run.sessionId, run.id);
    const budgets = withInputBudget(run.budgets);
    requireKnownCost(run.organizationId, 'retry', requestId, principal.userId);

    let resumed: RunRow | undefined;
    try {
      resumed = await deps.sessions.inLockedTransaction(
        run.organizationId,
        run.sessionId,
        async (tx) => {
          await checkCaps(tx, principal, run.sessionId, 'retry', requestId, budgets);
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
      if (isUniqueViolation(error, ACTIVE_RUN_CONSTRAINT)) throw conflict(ACTIVE_RUN_MESSAGE);
      throw error;
    }
    if (!resumed) throw conflict('Only an interrupted run can be retried');

    const context: Omit<RunContext, 'log'> = {
      organizationId: run.organizationId,
      sessionId: run.sessionId,
      caseId,
      runId: run.id,
      attempt: resumed.attempt,
      userId: principal.userId,
      requestId,
      caseSummary: summary,
      userMessage: userMessage?.content ?? '',
      dataBlocks: blocksFor(userMessage?.interaction ?? null, notes, history),
      budgets,
      policyVersionId: run.policyVersionId,
      priorDatasets,
      baseUsage: { inputTokens: run.inputTokens, outputTokens: run.outputTokens },
    };
    const done = drive(resumed, context, { enterGathering: false }, (log) => {
      log.info({ datasets: priorDatasets.length }, 'run retried');
    });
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

    startInteraction: (
      principal: Principal,
      input: { sessionId: string; interaction: Interaction; requestId: string },
    ): Promise<RunHandle> => admit(() => startInteraction(principal, input)),

    async cancelRun(principal: Principal, runId: string, requestId: string): Promise<RunSummary> {
      const { run } = await loadVisibleRun(principal, runId);
      const local = holder(run);
      if (local) {
        deps.logger.info({ requestId, ...runFields(run) }, 'cancelling run');
        local.stop({ kind: 'cancelled', by: { userId: principal.userId, requestId } });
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

    reapAll,

    /** Reaps one organization's stale runs; for tests and scoped maintenance. */
    reapInOrganization: (organizationId: string): Promise<number> => reap(organizationId),

    startReaper(intervalMs: number): void {
      reaper.start(intervalMs);
    },

    async shutdown(graceMs: number): Promise<void> {
      closing = true;
      const reaperStopped = reaper.stop();
      let timer: NodeJS.Timeout | undefined;
      const timedOut = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, graceMs);
      });
      try {
        await Promise.race([Promise.allSettled([...admissions]), timedOut]);
        const executors = [...active.values()];
        for (const executor of executors) executor.stop({ kind: 'shutdown' });
        const ended = Promise.allSettled([reaperStopped, ...executors.map((e) => e.done)]);
        await Promise.race([ended, timedOut]);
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
