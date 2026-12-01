import type { AgentRunner } from '@caselens/agent';
import type { Database } from '@caselens/db';
import { BUSINESS_DATA, type FixtureBusinessData } from '@caselens/fixtures';
import type { Logger } from 'pino';

import { createAuditService } from './features/audit';
import { createCaseDataSource, createCasesService } from './features/cases';
import { createDatasetsService } from './features/datasets';
import { createEventsService } from './features/events';
import { createOrganizationsService } from './features/organizations';
import { createPolicyService } from './features/policy';
import { createRunsService } from './features/runs';
import { createSessionsService } from './features/sessions';
import { createSurfacesService } from './features/surfaces';

export interface AgentRuntimeOptions {
  readonly db: Database;
  readonly logger: Logger;
  readonly runner: AgentRunner;
  readonly heartbeatIntervalMs: number;
  readonly staleAfterMs: number;
  readonly businessData?: Readonly<Record<string, FixtureBusinessData>>;
  readonly now?: () => Date;
}

export function createAgentRuntime(options: AgentRuntimeOptions) {
  const { db } = options;
  const cases = createCasesService(db);
  const sessions = createSessionsService(db, { cases });
  const events = createEventsService({ sessions });
  const datasets = createDatasetsService(db, { sessions, cases });
  const policy = createPolicyService(db);
  const organizations = createOrganizationsService(db);
  const audit = createAuditService(db);
  const surfaces = createSurfacesService(db, { events });
  const caseData = createCaseDataSource(db, {
    data: options.businessData ?? BUSINESS_DATA,
    resolveOrganizationSlug: (organizationId) => organizations.getSlug(organizationId),
  });
  const runs = createRunsService(db, {
    logger: options.logger,
    runner: options.runner,
    sessions,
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
    surfaces,
    caseData,
    runs,
  };
}

export type AgentRuntime = ReturnType<typeof createAgentRuntime>;
