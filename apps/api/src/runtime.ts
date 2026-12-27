import {
  createFakeRunner,
  createLanguageModel,
  createSdkRunner,
  estimateCostMicros,
  type AgentRunner,
  type FakeRunnerOptions,
} from '@caselens/agent';
import type { RunUsage } from '@caselens/contracts';
import type { Database } from '@caselens/db';
import { BUSINESS_DATA, type FixtureBusinessData } from '@caselens/fixtures';
import type { Logger } from 'pino';

import type { AuthPort } from './platform/auth';
import { MODEL_CALLS_OFF, type Config } from './platform/config';

import {
  createActionsService,
  createMockActionExecutor,
  type ActionExecutorPort,
} from './features/actions';
import { createAuditReader, createAuditService } from './features/audit';
import { createCaseDataSource, createCasesService } from './features/cases';
import { createDatasetsService } from './features/datasets';
import { createEventsService } from './features/events';
import { createMembersService, createOrganizationsService } from './features/organizations';
import { createPolicyService } from './features/policy';
import { createRunsService } from './features/runs';
import { createSessionsService } from './features/sessions';
import { createSurfacesService } from './features/surfaces';
import { createUsageService } from './features/usage';

export interface AgentRuntimeOptions {
  readonly db: Database;
  readonly logger: Logger;
  readonly runner: AgentRunner;
  /**
   * The member methods of `platform/auth`: approvals re-check the requester with `findMember`,
   * and the members routes list members and change roles.
   */
  readonly members: Pick<
    AuthPort,
    'findMember' | 'listMembers' | 'lockMembersForRoleChange' | 'setMemberRole'
  >;
  readonly heartbeatIntervalMs: number;
  readonly staleAfterMs: number;
  readonly estimateCost?: (usage: RunUsage) => number | null;
  readonly modelCallsOff?: boolean;
  readonly costUnknown?: boolean;
  readonly businessData?: Readonly<Record<string, FixtureBusinessData>>;
  readonly now?: () => Date;
  readonly actionExecutor?: ActionExecutorPort;
}

export function createAgentRuntime(options: AgentRuntimeOptions) {
  const { db } = options;
  const cases = createCasesService(db);
  const sessions = createSessionsService(db, { cases });
  const events = createEventsService(db, { sessions });
  const datasets = createDatasetsService(db, { sessions });
  const policy = createPolicyService(db);
  const organizations = createOrganizationsService(db);
  const audit = createAuditService(db);
  const auditReader = createAuditReader(db, { sessions });
  const members = createMembersService(db, { members: options.members, audit });
  const usage = createUsageService(db);
  const surfaces = createSurfacesService(db, { datasets, events, sessions });
  const caseData = createCaseDataSource(db, {
    data: options.businessData ?? BUSINESS_DATA,
    resolveOrganizationSlug: (organizationId) => organizations.getSlug(organizationId),
  });
  const actions = createActionsService(db, {
    logger: options.logger,
    sessions,
    cases,
    surfaces,
    events,
    audit,
    policy,
    caseData,
    organizations,
    members: options.members,
    executor: options.actionExecutor ?? createMockActionExecutor(),
  });
  const runs = createRunsService(db, {
    logger: options.logger,
    runner: options.runner,
    sessions,
    actions,
    cases,
    organizations,
    policy,
    events,
    surfaces,
    datasets,
    audit,
    caseData,
    heartbeatIntervalMs: options.heartbeatIntervalMs,
    staleAfterMs: options.staleAfterMs,
    ...(options.estimateCost ? { estimateCost: options.estimateCost } : {}),
    ...(options.modelCallsOff === undefined ? {} : { modelCallsOff: options.modelCallsOff }),
    ...(options.costUnknown === undefined ? {} : { costUnknown: options.costUnknown }),
    ...(options.now ? { now: options.now } : {}),
  });
  return {
    cases,
    sessions,
    events,
    datasets,
    policy,
    organizations,
    audit,
    auditReader,
    members,
    usage,
    surfaces,
    caseData,
    runs,
    actions,
  };
}

export type AgentRuntime = ReturnType<typeof createAgentRuntime>;

/** Stored as the run's model while the kill switch is on; its sessions are never created. */
export const MODEL_OFF_RUNNER: AgentRunner = {
  model: MODEL_CALLS_OFF,
  createSession: () => {
    throw new Error('Model calls are off (AGENT_KILL_SWITCH=on)');
  },
};

export function createRunner(agent: Config['agent']): AgentRunner {
  if (agent.modelCallsOff) return MODEL_OFF_RUNNER;
  if (agent.runner === 'fake') return createFakeRunner(fakeRunnerOptions(agent.fake));
  if (agent.model === undefined || agent.apiKey === undefined) {
    throw new Error('AGENT_RUNNER=sdk requires AGENT_MODEL and AGENT_API_KEY');
  }
  const { model, name } = createLanguageModel({
    provider: agent.provider,
    model: agent.model,
    apiKey: agent.apiKey,
  });
  return createSdkRunner({ model, name });
}

function fakeRunnerOptions(fake: Config['agent']['fake']): FakeRunnerOptions {
  if (fake === undefined) return {};
  const { scenarios, stepDelayMs } = fake;
  return {
    scenario: (summary) => scenarios.get(summary.externalRef) ?? 'happy',
    ...(stepDelayMs === undefined ? {} : { stepDelayMs, slowStepDelayMs: stepDelayMs }),
  };
}

export type RunCostPolicy = Required<
  Pick<AgentRuntimeOptions, 'estimateCost' | 'modelCallsOff' | 'costUnknown'>
>;

/**
 * How a run's cost is counted (ADR 0014, D9): from the prices; zero with the fake runner, whose
 * tokens cost nothing; with the SDK runner and no prices, unknown, so no run starts. The kill
 * switch calls no model, so it needs no prices either.
 */
export function runCostPolicy(
  agent: Config['agent'],
  runner: Config['agent']['runner'] = agent.runner,
): RunCostPolicy {
  const { prices, modelCallsOff } = agent;
  if (runner === 'fake') return { estimateCost: () => 0, modelCallsOff, costUnknown: false };
  return {
    estimateCost: (usage: RunUsage) => estimateCostMicros(usage, prices),
    modelCallsOff,
    costUnknown: prices === undefined,
  };
}

/** One line at start for an operator when runs will not call the model or will not start. */
export function logRunCostPolicy(logger: Logger, policy: RunCostPolicy): void {
  if (policy.modelCallsOff) {
    logger.warn(
      'kill switch on (AGENT_KILL_SWITCH=on): no model is called; every run publishes the template fallback, at no cost',
    );
  } else if (policy.costUnknown) {
    logger.warn(
      'run starts refused: AGENT_RUNNER=sdk needs AGENT_PRICE_INPUT_MICROS_PER_MTOK and AGENT_PRICE_OUTPUT_MICROS_PER_MTOK to count what a run costs',
    );
  }
}
