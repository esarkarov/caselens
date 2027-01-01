import { Writable } from 'node:stream';

import type { AgentRunner } from '@caselens/agent';
import {
  newId,
  type OrganizationSettings,
  type Principal,
  type Role,
  type RunUsage,
} from '@caselens/contracts';
import {
  asc,
  auditLog,
  cases,
  datasets,
  eq,
  events,
  messages,
  organizationSettings,
  policyClauses,
  policyVersions,
  runs,
  surfaces,
  toolExecutions,
} from '@caselens/db';
import { BUSINESS_DATA, ORGANIZATIONS, type FixtureBusinessData } from '@caselens/fixtures';

import type { ActionExecutorPort } from '../features/actions';
import { createAgentRuntime, type AgentRuntime } from '../runtime';
import type { Config } from '../platform/config';
import { createLogger } from '../platform/logging';
import { createHarness, createTenant, type Harness, type Tenant } from './integration';

const probeRunner: AgentRunner = {
  model: 'probe',
  createSession: () => ({ runPhase: () => Promise.reject(new Error('unused')) }),
};

function harborFixture() {
  const [first] = ORGANIZATIONS;
  if (!first) throw new Error('No fixture organization');
  return first;
}

const FIXTURE_ORG = harborFixture();

export interface RuntimeOptions {
  heartbeatIntervalMs?: number;
  staleAfterMs?: number;
  now?: () => Date;
  estimateCost?: (usage: RunUsage) => number | null;
  modelCallsOff?: boolean;
  costUnknown?: boolean;
  businessData?: Readonly<Record<string, FixtureBusinessData>>;
  actionExecutor?: ActionExecutorPort;
}

export interface LogCapture {
  readonly lines: Record<string, unknown>[];
  readonly stream: Writable;
  readonly level: Config['log']['level'];
}

export function captureLogs(level: LogCapture['level'] = 'info'): LogCapture {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString().split('\n')) {
        if (line.trim().length > 0) lines.push(JSON.parse(line) as Record<string, unknown>);
      }
      done();
    },
  });
  return { lines, stream, level };
}

export interface AgentBed {
  readonly harness: Harness;
  readonly tenant: Tenant;
  readonly slug: string;
  readonly policyVersionId: string;
  runtime(runner: AgentRunner, options?: RuntimeOptions, logs?: LogCapture): AgentRuntime;
  principal(role: Role, tenant?: Tenant): Principal;
  newCase(base: string, tenant?: Tenant): Promise<{ caseId: string; sessionId: string }>;
  setSettings(
    patch: Partial<OrganizationSettings & { runMaxInputTokens: number }>,
    tenant?: Tenant,
  ): Promise<void>;
  eventsOf(
    sessionId: string,
  ): Promise<
    { seq: number; type: string; runId: string | null; payload: Record<string, unknown> }[]
  >;
  rowsOf(runId: string, sessionId: string): Promise<RunRows>;
  close(): Promise<void>;
}

export interface RunRows {
  readonly run: typeof runs.$inferSelect | undefined;
  readonly toolExecutions: (typeof toolExecutions.$inferSelect)[];
  readonly messages: (typeof messages.$inferSelect)[];
  readonly datasets: (typeof datasets.$inferSelect)[];
  readonly audit: (typeof auditLog.$inferSelect)[];
  readonly surface: typeof surfaces.$inferSelect | undefined;
}

async function seedTenantPolicy(harness: Harness, organizationId: string): Promise<string> {
  const id = newId('policyVersion');
  await harness.database.db.insert(policyVersions).values({
    id,
    organizationId,
    version: 1,
    status: 'active',
    limits: FIXTURE_ORG.policy.limits,
  });
  await harness.database.db.insert(policyClauses).values(
    FIXTURE_ORG.policy.clauses.map((clause) => ({
      id: newId('policyClause'),
      organizationId,
      policyVersionId: id,
      clauseKey: clause.clauseKey,
      title: clause.title,
      text: clause.text,
      appliesTo: [...clause.appliesTo],
    })),
  );
  return id;
}

export async function createAgentBed(): Promise<AgentBed> {
  const harness = await createHarness();
  const tenant = await createTenant(harness);
  const policyVersionId = await seedTenantPolicy(harness, tenant.organizationId);
  const probe = createAgentRuntime({
    db: harness.database.db,
    logger: createLogger({ log: { level: 'silent' } }),
    runner: probeRunner,
    members: harness.auth.port,
    heartbeatIntervalMs: 60_000,
    staleAfterMs: 120_000,
  });
  const slug = (await probe.organizations.getSlug(tenant.organizationId)) ?? '';
  const { db } = harness.database;
  let counter = 0;

  const bed: AgentBed = {
    harness,
    tenant,
    slug,
    policyVersionId,

    runtime(runner, options = {}, logs) {
      return createAgentRuntime({
        db,
        logger: createLogger({ log: { level: logs?.level ?? 'info' } }, logs?.stream),
        runner,
        members: harness.auth.port,
        heartbeatIntervalMs: options.heartbeatIntervalMs ?? 200,
        staleAfterMs: options.staleAfterMs ?? 30_000,
        businessData: options.businessData ?? {
          [slug]: BUSINESS_DATA['harbor-goods'] as FixtureBusinessData,
        },
        ...(options.estimateCost ? { estimateCost: options.estimateCost } : {}),
        ...(options.modelCallsOff === undefined ? {} : { modelCallsOff: options.modelCallsOff }),
        ...(options.costUnknown === undefined ? {} : { costUnknown: options.costUnknown }),
        ...(options.now ? { now: options.now } : {}),
        ...(options.actionExecutor ? { actionExecutor: options.actionExecutor } : {}),
      });
    },

    principal(role, forTenant = tenant) {
      return {
        userId: forTenant.users[role].id,
        organizationId: forTenant.organizationId,
        role,
      };
    },

    async newCase(base, forTenant = tenant) {
      const fixture = ORGANIZATIONS.flatMap((org) => org.cases).find((c) => c.externalRef === base);
      if (!fixture) throw new Error(`No fixture case ${base}`);
      counter += 1;
      const caseId = newId('case');
      await db.insert(cases).values({
        id: caseId,
        organizationId: forTenant.organizationId,
        externalRef: `${base}-${String(counter)}-${caseId.slice(4, 10)}`,
        type: fixture.type,
        status: fixture.status,
        assigneeUserId: null,
        orderRef: fixture.orderRef,
        customerRef: fixture.customerRef,
        subject: fixture.subject,
      });
      const probeRuntime = bed.runtime(probeRunner);
      const session = await probeRuntime.sessions.getOrCreateSession(
        forTenant.organizationId,
        caseId,
        forTenant.users.tier2.id,
      );
      return { caseId, sessionId: session.id };
    },

    async setSettings(patch, forTenant = tenant) {
      const values = {
        organizationId: forTenant.organizationId,
        runMaxSteps: 12,
        runMaxToolCalls: 20,
        runMaxInputTokens: 200_000,
        runMaxOutputTokens: 8000,
        runTimeoutMs: 120_000,
        repairAttempts: 2,
        retentionDays: 30,
        ...patch,
      };
      await db
        .insert(organizationSettings)
        .values(values)
        .onConflictDoUpdate({ target: organizationSettings.organizationId, set: values });
    },

    async eventsOf(sessionId) {
      const rows = await db
        .select()
        .from(events)
        .where(eq(events.sessionId, sessionId))
        .orderBy(asc(events.seq));
      return rows.map((row) => ({
        seq: row.seq,
        type: row.type,
        runId: row.runId,
        payload: row.payload,
      }));
    },

    async rowsOf(runId, sessionId) {
      const [run] = await db.select().from(runs).where(eq(runs.id, runId));
      const [surface] = await db.select().from(surfaces).where(eq(surfaces.sessionId, sessionId));
      return {
        run,
        toolExecutions: await db
          .select()
          .from(toolExecutions)
          .where(eq(toolExecutions.runId, runId))
          .orderBy(asc(toolExecutions.createdAt), asc(toolExecutions.id)),
        messages: await db
          .select()
          .from(messages)
          .where(eq(messages.sessionId, sessionId))
          .orderBy(asc(messages.createdAt), asc(messages.id)),
        datasets: await db.select().from(datasets).where(eq(datasets.runId, runId)),
        audit: await db
          .select()
          .from(auditLog)
          .where(eq(auditLog.sessionId, sessionId))
          .orderBy(asc(auditLog.createdAt), asc(auditLog.id)),
        surface,
      };
    },

    close: () => harness.close(),
  };
  return bed;
}

export function typesOf(rows: readonly { type: string }[]): string[] {
  return rows.map((row) => row.type);
}

export function expectGapFree(rows: readonly { seq: number }[]): void {
  const seqs = rows.map((row) => row.seq);
  const first = seqs[0] ?? 1;
  const expected = seqs.map((_value, index) => first + index);
  if (JSON.stringify(seqs) !== JSON.stringify(expected)) {
    throw new Error(`Sequence has gaps: ${seqs.join(',')}`);
  }
}

export async function waitFor(
  condition: () => Promise<boolean> | boolean,
  timeoutMs = 10_000,
  intervalMs = 20,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Condition not met within ${String(timeoutMs)} ms`);
}
