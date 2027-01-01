import {
  AgentRunError,
  nextRequestPassesBudget,
  type AgentHooks,
  type AgentPorts,
  type AgentRunner,
  type AgentSession,
  type DataBlock,
  type PriorDataset,
  type ToolDecision,
} from '@caselens/agent';
import { buildFallbackSurface } from '@caselens/catalog';
import {
  ACTIVE_RUN_STATUSES,
  PHASE_TOOLS,
  newId,
  type AgentPhase,
  type CaseSummary,
  type RunErrorCode,
  type RunPhase,
  type RunStatus,
  type RunUsage,
  type SurfaceIssue,
  type SurfaceToolResult,
} from '@caselens/contracts';
import type { Database, Transaction } from '@caselens/db';
import type { Logger } from 'pino';

import { hashJson } from '../../platform/hashing';
import { describeFailure } from '../../platform/logging';
import type { AuditService } from '../audit';
import type { CaseDataSource } from '../cases';
import type { DatasetsService } from '../datasets';
import type { EventsService } from '../events';
import type { PolicyService } from '../policy';
import type { SessionsService } from '../sessions';
import type { NotPatchable, SurfacesService } from '../surfaces';
import type { AttemptBudgets } from './caps';
import { ERROR_MESSAGES, FALLBACK_SURFACE_ID, PHASE_LABELS } from './messages';
import { summarizeArgs } from './redact';
import type { RunRow, createRunsRepository } from './repository';

export interface RunEnv {
  readonly db: Database;
  readonly logger: Logger;
  readonly runner: AgentRunner;
  readonly repository: ReturnType<typeof createRunsRepository>;
  readonly sessions: Pick<SessionsService, 'inLockedTransaction'>;
  readonly events: Pick<EventsService, 'appendServerEvent'>;
  readonly surfaces: Pick<SurfacesService, 'publishSurface' | 'patchSurface' | 'getCurrent'>;
  readonly datasets: Pick<DatasetsService, 'createDataset'>;
  readonly policy: Pick<PolicyService, 'searchClauses'>;
  readonly audit: Pick<AuditService, 'append'>;
  readonly caseData: Pick<CaseDataSource, 'forCase'>;
  readonly heartbeatIntervalMs: number;
  readonly estimateCost?: (usage: RunUsage) => number | null;
  /** The kill switch: no session is created, so no model is called. */
  readonly modelCallsOff: boolean;
  now(): Date;
}

export interface RunContext {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly caseId: string;
  readonly runId: string;
  readonly attempt: number;
  readonly userId: string;
  readonly requestId: string;
  readonly caseSummary: CaseSummary;
  readonly userMessage: string;
  readonly dataBlocks: readonly DataBlock[];
  readonly budgets: AttemptBudgets;
  readonly policyVersionId: string | null;
  readonly priorDatasets: readonly PriorDataset[];
  readonly baseUsage: RunUsage;
  readonly log: Logger;
}

interface Actor {
  readonly userId: string;
  readonly requestId: string;
}

export type RunStop =
  | { readonly kind: 'cancelled'; readonly by: Actor }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'budget'; readonly detail: string }
  | { readonly kind: 'surface_invalid' }
  | { readonly kind: 'shutdown' }
  | { readonly kind: 'lost' };

export interface RunExecutor {
  readonly attempt: number;
  stop(reason: RunStop): void;
  readonly done: Promise<RunRow | undefined>;
}

export class RunLostError extends Error {
  override readonly name = 'RunLostError';

  constructor() {
    super('The run is no longer active');
  }
}

const NO_SURFACE: SurfaceIssue = {
  path: '',
  code: 'no_surface',
  message: 'No surface was accepted. Call publishSurface with the complete surface.',
};

const MODEL_OFF_TEXT =
  'The AI model is switched off on this server, so this view was made from the case facts without it. No analysis or proposed actions are included.';

const NOT_PATCHABLE: NotPatchable = 'not_patchable';

/** Known by the code in the server's own result, never by its text or by what the model sent. */
const isRefusedPatch = (result: SurfaceToolResult): boolean =>
  !result.ok && result.issues.length === 1 && result.issues[0]?.code === NOT_PATCHABLE;

class PatchRefused extends Error {
  override readonly name = 'PatchRefused';

  constructor(readonly result: SurfaceToolResult) {
    super('The stored view is a CaseLens template');
  }
}

const CUT_OFF: SurfaceIssue = {
  path: '',
  code: 'response_cut_off',
  message:
    'Your response reached the output limit before it ended, so nothing in it was run. Call publishSurface once with a shorter surface.',
};

export function startRunExecutor(
  env: RunEnv,
  ctx: RunContext,
  options: { readonly enterGathering: boolean },
): RunExecutor {
  const controller = new AbortController();
  const { signal } = controller;
  const { budgets, log } = ctx;
  const scope = { organizationId: ctx.organizationId, sessionId: ctx.sessionId, runId: ctx.runId };

  const state = {
    stop: undefined as RunStop | undefined,
    failure: undefined as unknown,
    steps: 0,
    toolCalls: 0,
    inputTokens: 0,
    previousRequestTokens: 0,
    outputTokens: 0,
    repairsUsed: 0,
    surfaceOk: false,
    closed: false,
    finishing: false,
    superseded: false,
    agentPhase: 'gathering' as AgentPhase,
    finalText: '',
  };
  const pending = new Map<
    string,
    { argsHash: string; argsSummary: ReturnType<typeof summarizeArgs> }
  >();
  let chain: Promise<unknown> = Promise.resolve();

  const stopRun = (reason: RunStop) => {
    if (state.stop) return;
    state.stop = reason;
    controller.abort(new Error(`run stopped: ${reason.kind}`));
  };

  const abandon = () => {
    if (!state.superseded) {
      state.superseded = true;
      log.warn(
        { attempt: ctx.attempt },
        'late write dropped: this executor no longer holds the run',
      );
    }
    stopRun({ kind: 'lost' });
  };

  const write = <T>(work: () => Promise<T>): Promise<T> => {
    const next = chain.then(async () => {
      if (state.closed) throw new Error('The run is closed');
      try {
        return await work();
      } catch (error) {
        if (error instanceof RunLostError) abandon();
        throw error;
      }
    });
    chain = next.catch(() => undefined);
    return next;
  };

  /**
   * The only way this executor writes. The session lock orders the check against the reaper,
   * retry and cancel, which take it too, so what passes here commits while the run is still ours.
   */
  const owned = <T>(work: (tx: Transaction) => Promise<T>): Promise<T> =>
    env.sessions.inLockedTransaction(ctx.organizationId, ctx.sessionId, async (tx) => {
      const held = await env.repository.isHeldBy(tx, ctx.organizationId, ctx.runId, ctx.attempt);
      if (!held) throw new RunLostError();
      return work(tx);
    });

  const usage = (): RunUsage => ({
    inputTokens: ctx.baseUsage.inputTokens + state.inputTokens,
    outputTokens: ctx.baseUsage.outputTokens + state.outputTokens,
  });

  /** With the model off, no token is used, so a run without earlier tokens costs nothing. */
  const costOf = (total: RunUsage): number | null | undefined => {
    const estimated = env.estimateCost?.(total);
    if (!env.modelCallsOff || (estimated !== undefined && estimated !== null)) return estimated;
    return total.inputTokens === 0 && total.outputTokens === 0 ? 0 : null;
  };

  const usageFields = () => {
    const total = usage();
    const cost = costOf(total);
    return { ...total, ...(cost === undefined ? {} : { costMicros: cost }) };
  };

  const enterPhase = async (tx: Transaction, to: RunPhase, label: string) => {
    const row = await env.repository.transition(tx, ctx.organizationId, ctx.runId, {
      from: ACTIVE_RUN_STATUSES,
      to,
      phase: to,
      now: env.now(),
      ...usageFields(),
    });
    if (!row) throw new RunLostError();
    await env.events.appendServerEvent(tx, {
      ...scope,
      type: 'run.phase',
      payload: { runId: ctx.runId, phase: to, label },
    });
  };
  const moveTo = (to: RunPhase, label: string) =>
    write(() => owned((tx) => enterPhase(tx, to, label)));

  const isStopped = () => state.stop !== undefined;

  const inputBudgetSpent = () =>
    nextRequestPassesBudget(state.inputTokens, state.previousRequestTokens, budgets.maxInputTokens);

  const remaining = () => ({
    maxSteps: budgets.maxSteps - state.steps,
    maxInputTokens: budgets.maxInputTokens - state.inputTokens,
    maxOutputTokens: budgets.maxOutputTokens - state.outputTokens,
  });

  const hooks: AgentHooks = {
    onModelWarnings(warningCodes) {
      log.warn({ warningCodes }, 'the model SDK reported warnings');
    },

    async onToolStarted(event) {
      pending.set(event.toolCallId, {
        argsHash: hashJson(event.args),
        argsSummary: summarizeArgs(event.args),
      });
      let decision: ToolDecision = { allowed: true };
      if (state.stop) {
        decision = { allowed: false, code: 'tool_not_allowed', message: 'The run is stopping' };
      } else if (!PHASE_TOOLS[state.agentPhase].includes(event.tool)) {
        decision = {
          allowed: false,
          code: 'tool_not_allowed',
          message: `${event.tool} is not available while ${state.agentPhase}`,
        };
      } else {
        state.toolCalls += 1;
        if (state.toolCalls > budgets.maxToolCalls) {
          stopRun({ kind: 'budget', detail: 'tool calls' });
          decision = {
            allowed: false,
            code: 'tool_not_allowed',
            message: 'The tool-call budget is spent',
          };
        }
      }
      await write(() =>
        owned((tx) =>
          env.events.appendServerEvent(tx, {
            ...scope,
            type: 'tool.started',
            payload: { runId: ctx.runId, toolCallId: event.toolCallId, tool: event.tool },
          }),
        ),
      );
      return decision;
    },

    async onToolFinished(event) {
      const recorded = pending.get(event.toolCallId);
      pending.delete(event.toolCallId);
      if (event.cause !== undefined) {
        log.warn({ ...describeFailure(event.cause), tool: event.tool }, 'tool execution failed');
      }
      await write(() =>
        owned(async (tx) => {
          await env.repository.insertToolExecution(tx, ctx.organizationId, {
            id: newId('toolExecution'),
            runId: ctx.runId,
            toolCallId: event.toolCallId,
            toolName: event.tool,
            argsHash: recorded?.argsHash ?? hashJson(undefined),
            argsSummary: recorded?.argsSummary ?? {},
            status: event.ok ? 'ok' : 'error',
            datasetId: event.datasetId ?? null,
            errorCode: event.errorCode ?? null,
            durationMs: event.durationMs,
          });
          await env.events.appendServerEvent(tx, {
            ...scope,
            type: 'tool.finished',
            payload: {
              runId: ctx.runId,
              toolCallId: event.toolCallId,
              tool: event.tool,
              ok: event.ok,
              ...(event.datasetId === undefined ? {} : { datasetId: event.datasetId }),
              ...(event.rowCount === undefined ? {} : { rowCount: event.rowCount }),
              ...(event.previewRows === undefined ? {} : { previewRows: event.previewRows }),
              ...(event.cutColumns === undefined ? {} : { cutColumns: [...event.cutColumns] }),
              summary: event.summary.slice(0, 500),
            },
          });
        }),
      );
    },

    async onText(text) {
      if (text.trim().length === 0) return;
      if (state.agentPhase === 'composing' && !state.surfaceOk) return;
      state.finalText = text;
      await write(() =>
        owned((tx) =>
          env.events.appendServerEvent(tx, {
            ...scope,
            type: 'text.delta',
            payload: { runId: ctx.runId, text },
          }),
        ),
      );
    },

    async onStep(step) {
      // True only when a runner sent this request although it had to stop before it.
      const sentPastBudget = inputBudgetSpent();
      state.steps += 1;
      state.inputTokens += step.inputTokens;
      state.previousRequestTokens = step.inputTokens;
      state.outputTokens += step.outputTokens;
      if (state.steps > budgets.maxSteps) stopRun({ kind: 'budget', detail: 'steps' });
      else if (sentPastBudget) stopRun({ kind: 'budget', detail: 'input tokens' });
      else if (state.outputTokens > budgets.maxOutputTokens) {
        stopRun({ kind: 'budget', detail: 'output tokens' });
      }
      await write(() =>
        owned(async (tx) => {
          const held = await env.repository.recordUsage(
            tx,
            ctx.organizationId,
            ctx.runId,
            ctx.attempt,
            usageFields(),
          );
          if (!held) throw new RunLostError();
        }),
      );
    },
  };

  const surfaceCall = (apply: (tx: Transaction) => Promise<SurfaceToolResult>) =>
    write(async (): Promise<SurfaceToolResult> => {
      signal.throwIfAborted();
      let result: SurfaceToolResult;
      try {
        result = await owned(async (tx) => {
          await enterPhase(tx, 'validating', PHASE_LABELS.validating);
          const applied = await apply(tx);
          if (isRefusedPatch(applied)) throw new PatchRefused(applied);
          return applied;
        });
      } catch (error) {
        // Rolled back: the run stays where it was, and the refusal costs no repair attempt.
        if (error instanceof PatchRefused) return error.result;
        throw error;
      }
      if (result.ok) {
        state.surfaceOk = true;
        return result;
      }
      state.repairsUsed += 1;
      log.warn(
        {
          issueCodes: result.issues.map((issue) => issue.code),
          attempt: state.repairsUsed,
          repairAttempts: budgets.repairAttempts,
        },
        'surface validation failed',
      );
      if (state.repairsUsed > budgets.repairAttempts) {
        stopRun({ kind: 'surface_invalid' });
        return result;
      }
      await owned((tx) => enterPhase(tx, 'composing', PHASE_LABELS.repairing));
      return result;
    });

  const ports: AgentPorts = {
    caseData: env.caseData.forCase(ctx.organizationId, ctx.caseId),
    datasets: {
      async store(input) {
        const { id, ...stored } = await write(() =>
          owned((tx) =>
            env.datasets.createDataset(
              ctx.organizationId,
              {
                sessionId: ctx.sessionId,
                runId: ctx.runId,
                toolName: input.toolName,
                columns: [...input.columns],
                rows: [...input.rows],
              },
              tx,
            ),
          ),
        );
        return { datasetId: id, columns: [...input.columns], ...stored };
      },
    },
    policy: {
      getActiveVersion: () =>
        Promise.resolve(ctx.policyVersionId === null ? null : { id: ctx.policyVersionId }),
      searchPolicy: (query) =>
        ctx.policyVersionId === null
          ? Promise.resolve([])
          : env.policy.searchClauses(ctx.organizationId, ctx.policyVersionId, query),
    },
    surface: {
      async getCurrent() {
        const current = await env.surfaces.getCurrent(ctx.organizationId, ctx.sessionId);
        return current === null ? null : { surfaceId: current.surfaceId, rev: current.rev };
      },
      publish: (surface) =>
        surfaceCall((tx) => env.surfaces.publishSurface(scope, surface, 'agent', tx)),
      patch: (patch) => surfaceCall((tx) => env.surfaces.patchSurface(scope, patch, tx)),
    },
  };

  const runAgentPhase = async (
    session: AgentSession,
    phase: AgentPhase,
    repairIssues?: readonly SurfaceIssue[],
  ): Promise<'done' | 'cut_off' | undefined> => {
    const limits = remaining();
    if (limits.maxSteps <= 0) stopRun({ kind: 'budget', detail: 'steps' });
    else if (limits.maxOutputTokens <= 0) stopRun({ kind: 'budget', detail: 'output tokens' });
    else if (inputBudgetSpent()) stopRun({ kind: 'budget', detail: 'input tokens' });
    if (isStopped()) return undefined;
    const outcome = await session.runPhase({
      phase,
      tools: PHASE_TOOLS[phase],
      limits,
      ...(repairIssues ? { repairIssues } : {}),
    });
    if (isStopped()) return undefined;
    if (outcome.stop === 'done') return 'done';
    if (outcome.stop === 'cut_off' && phase === 'composing') return 'cut_off';
    stopRun({ kind: 'budget', detail: outcome.stop });
    return undefined;
  };

  /** The kill switch: the case facts go into the template fallback, with a sentence that says so. */
  const runWithoutModel = async () => {
    if (options.enterGathering) await moveTo('gathering', PHASE_LABELS.gathering);
    state.finalText = MODEL_OFF_TEXT;
    await write(() =>
      owned((tx) =>
        env.events.appendServerEvent(tx, {
          ...scope,
          type: 'text.delta',
          payload: { runId: ctx.runId, text: MODEL_OFF_TEXT },
        }),
      ),
    );
  };

  const runPhases = async () => {
    if (env.modelCallsOff) {
      await runWithoutModel();
      return;
    }
    const session = env.runner.createSession({
      caseSummary: ctx.caseSummary,
      userMessage: ctx.userMessage,
      dataBlocks: ctx.dataBlocks,
      priorDatasets: ctx.priorDatasets,
      ports,
      hooks,
      signal,
    });

    if (options.enterGathering) await moveTo('gathering', PHASE_LABELS.gathering);
    if ((await runAgentPhase(session, 'gathering')) === undefined) return;

    state.agentPhase = 'analyzing';
    await moveTo('analyzing', PHASE_LABELS.analyzing);
    if ((await runAgentPhase(session, 'analyzing')) === undefined) return;

    state.agentPhase = 'composing';
    await moveTo('composing', PHASE_LABELS.composing);
    let issues: readonly SurfaceIssue[] | undefined;
    for (;;) {
      const ended = await runAgentPhase(session, 'composing', issues);
      if (ended === undefined || state.surfaceOk) return;
      const issue = ended === 'cut_off' ? CUT_OFF : NO_SURFACE;
      issues = [issue];
      state.repairsUsed += 1;
      log.warn(
        { issueCodes: [issue.code], attempt: state.repairsUsed },
        ended === 'cut_off' ? 'composing response cut off' : 'no surface published',
      );
      if (state.repairsUsed > budgets.repairAttempts) {
        stopRun({ kind: 'surface_invalid' });
        return;
      }
      await moveTo('composing', PHASE_LABELS.repairing);
    }
  };

  interface Ending {
    to: RunStatus;
    errorCode?: RunErrorCode;
    fallback?: 'model_off' | 'view_failed';
    message?: boolean;
    by?: Actor;
  }

  const finish = (ending: Ending) =>
    write(() =>
      owned(async (tx) => {
        if (ending.fallback) {
          const fallback = await env.surfaces.publishSurface(
            scope,
            buildFallbackSurface(ctx.caseSummary, {
              surfaceId: FALLBACK_SURFACE_ID,
              reason: ending.fallback,
            }),
            ending.fallback === 'model_off' ? 'template_model_off' : 'template_view_failed',
            tx,
          );
          if (!fallback.ok) throw new Error('The fallback surface was rejected');
        }
        const finished = ending.to !== 'interrupted';
        const row = await env.repository.transition(tx, ctx.organizationId, ctx.runId, {
          from: ACTIVE_RUN_STATUSES,
          to: ending.to,
          now: env.now(),
          errorCode: ending.errorCode ?? null,
          finished,
          ...usageFields(),
        });
        if (!row) throw new RunLostError();

        if (ending.message && state.finalText.length > 0) {
          await env.repository.insertMessage(tx, ctx.organizationId, {
            id: newId('message'),
            sessionId: ctx.sessionId,
            runId: ctx.runId,
            authorUserId: null,
            role: 'agent',
            content: state.finalText,
            clientMsgId: null,
            interaction: null,
          });
        }
        if (ending.to === 'awaiting_user') {
          await env.events.appendServerEvent(tx, {
            ...scope,
            type: 'run.finished',
            payload: { runId: ctx.runId, status: 'awaiting_user' },
          });
        } else if (ending.to === 'cancelled') {
          await env.events.appendServerEvent(tx, {
            ...scope,
            type: 'run.cancelled',
            payload: { runId: ctx.runId },
          });
        } else if (ending.errorCode !== undefined) {
          await env.events.appendServerEvent(tx, {
            ...scope,
            type: 'run.error',
            payload: {
              runId: ctx.runId,
              code: ending.errorCode,
              message: ERROR_MESSAGES[ending.errorCode],
            },
          });
        }
        await env.audit.append(
          ctx.organizationId,
          {
            actorUserId: ending.by?.userId ?? ctx.userId,
            type: 'run.ended',
            subjectType: 'run',
            subjectId: ctx.runId,
            sessionId: ctx.sessionId,
            requestId: ending.by?.requestId ?? ctx.requestId,
            details: {
              status: ending.to,
              errorCode: ending.errorCode ?? null,
              steps: state.steps,
              toolCalls: state.toolCalls,
              inputTokens: usage().inputTokens,
              outputTokens: usage().outputTokens,
            },
          },
          tx,
        );
      }),
    );

  const failureCode = (error: unknown): RunErrorCode =>
    error instanceof AgentRunError ? error.code : 'internal_error';

  const chooseEnding = (): Ending | undefined => {
    const { stop } = state;
    switch (stop?.kind) {
      case 'lost':
        return undefined;
      case 'cancelled':
        return { to: 'cancelled', by: stop.by };
      case 'shutdown':
        return { to: 'interrupted', errorCode: 'interrupted' };
      case 'timeout':
        return { to: 'failed', errorCode: 'timeout' };
      case 'budget':
        return { to: 'failed', errorCode: 'budget_exceeded' };
      case 'surface_invalid':
        return { to: 'failed', errorCode: 'surface_invalid', fallback: 'view_failed' };
      case undefined:
        break;
    }
    if (state.failure instanceof RunLostError) return undefined;
    if (state.failure !== undefined) {
      const code = failureCode(state.failure);
      if (code === 'internal_error') {
        log.error(describeFailure(state.failure), 'run failed unexpectedly');
      } else {
        const {
          errorName,
          causeName,
          providerStatus,
          providerErrorType,
          providerRequestId,
          providerReason,
        } = describeFailure(state.failure);
        log.warn(
          {
            code,
            errorName,
            causeName,
            providerStatus,
            providerErrorType,
            providerRequestId,
            providerReason,
          },
          'agent run failed',
        );
      }
      return { to: 'failed', errorCode: code };
    }
    if (state.surfaceOk) return { to: 'awaiting_user', message: true };
    if (env.modelCallsOff) return { to: 'awaiting_user', fallback: 'model_off', message: true };
    return { to: 'failed', errorCode: 'internal_error' };
  };

  const timeout = setTimeout(() => {
    stopRun({ kind: 'timeout' });
  }, budgets.timeoutMs);
  const heartbeat = setInterval(() => {
    env.repository
      .touchHeartbeat(env.db, ctx.organizationId, ctx.runId, ctx.attempt, env.now())
      .then((held) => {
        // A beat that was in flight while the run finished says nothing about ownership.
        if (!held && !state.finishing) abandon();
      })
      .catch((err: unknown) => {
        log.warn(describeFailure(err), 'heartbeat failed');
      });
  }, env.heartbeatIntervalMs);

  const drive = async (): Promise<RunRow | undefined> => {
    try {
      await runPhases();
    } catch (error) {
      state.failure = error;
    } finally {
      clearTimeout(timeout);
      clearInterval(heartbeat);
    }

    state.finishing = true;
    const ending = chooseEnding();
    if (ending) {
      try {
        await finish(ending);
      } catch (error) {
        // A lost run was reported when its write was dropped.
        if (error instanceof RunLostError) {
          // Nothing left to write.
        } else if (ending.fallback) {
          log.error(describeFailure(error), 'fallback surface could not be published');
          await finish({ to: 'failed', errorCode: 'surface_invalid' }).catch((err: unknown) => {
            log.error(describeFailure(err), 'run could not be finalized');
          });
        } else {
          log.error(describeFailure(error), 'run could not be finalized');
        }
      }
    }
    state.closed = true;
    return env.repository.find(env.db, ctx.organizationId, ctx.runId);
  };

  return { attempt: ctx.attempt, stop: stopRun, done: drive() };
}
