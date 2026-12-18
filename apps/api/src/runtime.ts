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
import type { Config } from './platform/config';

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
  readonly businessData?: Readonly<Record<string, FixtureBusinessData>>;
  readonly now?: () => Date;
  readonly actionExecutor?: ActionExecutorPort;
}

export function createAgentRuntime(options: AgentRuntimeOptions) {
  const { db } = options;
  const cases = createCasesService(db);
  const sessions = createSessionsService(db, { cases });
  const events = createEventsService(db, { sessions });
  const datasets = createDatasetsService(db, { sessions, cases });
  const policy = createPolicyService(db);
  const organizations = createOrganizationsService(db);
  const audit = createAuditService(db);
  const auditReader = createAuditReader(db, { sessions });
  const members = createMembersService(db, { members: options.members, audit });
  const usage = createUsageService(db);
  const surfaces = createSurfacesService(db, { events, sessions });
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

export function createRunner(agent: Config['agent']): AgentRunner {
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

export function createCostEstimator(agent: Config['agent']) {
  return (usage: RunUsage) => estimateCostMicros(usage, agent.prices);
}
