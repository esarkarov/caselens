import type {
  ActionId,
  ActionStatus,
  ApprovalStatus,
  CaseStatus,
  CurrencyCode,
  CaseType,
  DatasetColumn,
  DenialReason,
  JsonObject,
  MessageRole,
  PolicyLimits,
  PolicyStatus,
  Role,
  RunBudgets,
  RunErrorCode,
  RunPhase,
  RunStatus,
  Surface,
} from '@caselens/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { organization, user } from './auth-schema';

const createdAt = () =>
  timestamp('created_at', { withTimezone: true, precision: 3 }).defaultNow().notNull();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true, precision: 3 })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull();
const organizationId = () =>
  text('organization_id')
    .notNull()
    .references(() => organization.id);

/** The caps of an organization without a settings row, and the column defaults (ADR 0014, D9). */
export const RUN_CAP_DEFAULTS = {
  dailyRunCap: 200,
  monthlySpendCeilingMicros: 50_000_000,
  runMaxInputTokens: 200_000,
} as const;

/** What `runs.budgets` holds. Runs stored before migration 0010 have no input budget. */
export type StoredRunBudgets = RunBudgets & { readonly maxInputTokens?: number };

export const organizationSettings = pgTable(
  'organization_settings',
  {
    organizationId: organizationId().primaryKey(),
    runMaxSteps: integer('run_max_steps').notNull(),
    runMaxToolCalls: integer('run_max_tool_calls').notNull(),
    runMaxOutputTokens: integer('run_max_output_tokens').notNull(),
    runTimeoutMs: integer('run_timeout_ms').notNull(),
    repairAttempts: integer('repair_attempts').notNull(),
    retentionDays: integer('retention_days').notNull(),
    approvalTtlMs: integer('approval_ttl_ms').notNull().default(86_400_000),
    dailyRunCap: integer('daily_run_cap').notNull().default(RUN_CAP_DEFAULTS.dailyRunCap),
    monthlySpendCeilingMicros: bigint('monthly_spend_ceiling_micros', { mode: 'number' })
      .notNull()
      .default(RUN_CAP_DEFAULTS.monthlySpendCeilingMicros),
    runMaxInputTokens: integer('run_max_input_tokens')
      .notNull()
      .default(RUN_CAP_DEFAULTS.runMaxInputTokens),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('organization_settings_daily_run_cap_ck', sql`${t.dailyRunCap} >= 0`),
    check(
      'organization_settings_monthly_spend_ceiling_ck',
      sql`${t.monthlySpendCeilingMicros} >= 0`,
    ),
    check('organization_settings_run_max_input_tokens_ck', sql`${t.runMaxInputTokens} > 0`),
  ],
);

export const cases = pgTable(
  'cases',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    externalRef: text('external_ref').notNull(),
    type: text('type').$type<CaseType>().notNull(),
    status: text('status').$type<CaseStatus>().notNull(),
    assigneeUserId: text('assignee_user_id').references(() => user.id),
    orderRef: text('order_ref'),
    customerRef: text('customer_ref').notNull(),
    subject: text('subject').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('cases_organization_external_ref_uq').on(t.organizationId, t.externalRef),
    unique('cases_organization_id_uq').on(t.organizationId, t.id),
    index('cases_organization_created_idx').on(t.organizationId, t.createdAt, t.id),
    index('cases_assignee_idx').on(t.organizationId, t.assigneeUserId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    caseId: text('case_id').notNull().unique('sessions_case_id_uq'),
    status: text('status').$type<'active' | 'closed'>().notNull(),
    lastSeq: integer('last_seq').notNull().default(0),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: 'sessions_case_fk',
      columns: [t.organizationId, t.caseId],
      foreignColumns: [cases.organizationId, cases.id],
    }),
    unique('sessions_organization_id_uq').on(t.organizationId, t.id),
    index('sessions_organization_idx').on(t.organizationId),
  ],
);

export const events = pgTable(
  'events',
  {
    organizationId: organizationId(),
    sessionId: text('session_id').notNull(),
    seq: integer('seq').notNull(),
    runId: text('run_id'),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<JsonObject>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'events_pk', columns: [t.sessionId, t.seq] }),
    foreignKey({
      name: 'events_session_fk',
      columns: [t.organizationId, t.sessionId],
      foreignColumns: [sessions.organizationId, sessions.id],
    }),
    foreignKey({
      name: 'events_run_fk',
      columns: [t.organizationId, t.runId],
      foreignColumns: [runs.organizationId, runs.id],
    }),
    index('events_organization_idx').on(t.organizationId),
  ],
);

export const datasets = pgTable(
  'datasets',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    sessionId: text('session_id').notNull(),
    runId: text('run_id'),
    toolName: text('tool_name').notNull(),
    columns: jsonb('columns').$type<DatasetColumn[]>().notNull(),
    rowCount: integer('row_count').notNull(),
    preview: jsonb('preview').$type<JsonObject[]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'datasets_session_fk',
      columns: [t.organizationId, t.sessionId],
      foreignColumns: [sessions.organizationId, sessions.id],
    }),
    foreignKey({
      name: 'datasets_run_fk',
      columns: [t.organizationId, t.runId],
      foreignColumns: [runs.organizationId, runs.id],
    }),
    unique('datasets_organization_id_uq').on(t.organizationId, t.id),
    index('datasets_organization_session_idx').on(t.organizationId, t.sessionId),
  ],
);

export const datasetRows = pgTable(
  'dataset_rows',
  {
    organizationId: organizationId(),
    datasetId: text('dataset_id').notNull(),
    idx: integer('idx').notNull(),
    row: jsonb('row').$type<JsonObject>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'dataset_rows_pk', columns: [t.datasetId, t.idx] }),
    foreignKey({
      name: 'dataset_rows_dataset_fk',
      columns: [t.organizationId, t.datasetId],
      foreignColumns: [datasets.organizationId, datasets.id],
    }),
    index('dataset_rows_organization_idx').on(t.organizationId),
  ],
);

export const policyVersions = pgTable(
  'policy_versions',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    version: integer('version').notNull(),
    status: text('status').$type<PolicyStatus>().notNull(),
    limits: jsonb('limits').$type<PolicyLimits>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('policy_versions_organization_version_uq').on(t.organizationId, t.version),
    unique('policy_versions_organization_id_uq').on(t.organizationId, t.id),
    uniqueIndex('policy_versions_one_active_uq')
      .on(t.organizationId)
      .where(sql`${t.status} = 'active'`),
  ],
);

export const policyClauses = pgTable(
  'policy_clauses',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    policyVersionId: text('policy_version_id').notNull(),
    clauseKey: text('clause_key').notNull(),
    title: text('title').notNull(),
    text: text('text').notNull(),
    appliesTo: text('applies_to').array().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'policy_clauses_version_fk',
      columns: [t.organizationId, t.policyVersionId],
      foreignColumns: [policyVersions.organizationId, policyVersions.id],
    }),
    unique('policy_clauses_version_key_uq').on(t.policyVersionId, t.clauseKey),
    index('policy_clauses_organization_idx').on(t.organizationId),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    sessionId: text('session_id'),
    actorUserId: text('actor_user_id').references(() => user.id),
    type: text('type').notNull(),
    subjectType: text('subject_type').notNull(),
    subjectId: text('subject_id').notNull(),
    details: jsonb('details').$type<JsonObject>().notNull(),
    requestId: text('request_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'audit_log_session_fk',
      columns: [t.organizationId, t.sessionId],
      foreignColumns: [sessions.organizationId, sessions.id],
    }),
    index('audit_log_organization_created_idx').on(t.organizationId, t.createdAt),
    index('audit_log_organization_session_created_idx').on(
      t.organizationId,
      t.sessionId,
      t.createdAt,
    ),
  ],
);

export const runs = pgTable(
  'runs',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    sessionId: text('session_id').notNull(),
    startedBy: text('started_by')
      .notNull()
      .references(() => user.id),
    status: text('status').$type<RunStatus>().notNull(),
    phase: text('phase').$type<RunPhase>(),
    attempt: integer('attempt').notNull().default(1),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true, precision: 3 })
      .defaultNow()
      .notNull(),
    model: text('model').notNull(),
    policyVersionId: text('policy_version_id'),
    budgets: jsonb('budgets').$type<StoredRunBudgets>().notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costMicros: bigint('cost_micros', { mode: 'number' }),
    errorCode: text('error_code').$type<RunErrorCode>(),
    startedAt: timestamp('started_at', { withTimezone: true, precision: 3 }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true, precision: 3 }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'runs_session_fk',
      columns: [t.organizationId, t.sessionId],
      foreignColumns: [sessions.organizationId, sessions.id],
    }),
    foreignKey({
      name: 'runs_policy_version_fk',
      columns: [t.organizationId, t.policyVersionId],
      foreignColumns: [policyVersions.organizationId, policyVersions.id],
    }),
    unique('runs_organization_id_uq').on(t.organizationId, t.id),
    index('runs_status_heartbeat_idx').on(t.status, t.heartbeatAt),
    index('runs_organization_session_idx').on(t.organizationId, t.sessionId),
    index('runs_organization_started_idx').on(t.organizationId, t.startedAt),
    uniqueIndex('runs_one_active_per_session_uq')
      .on(t.sessionId)
      .where(sql`${t.status} in ('queued', 'gathering', 'analyzing', 'composing', 'validating')`),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    sessionId: text('session_id').notNull(),
    runId: text('run_id'),
    authorUserId: text('author_user_id').references(() => user.id),
    role: text('role').$type<MessageRole>().notNull(),
    content: text('content').notNull(),
    clientMsgId: text('client_msg_id'),
    interaction: jsonb('interaction').$type<JsonObject>(),
    createdAt: createdAt(),
  },
  (t) => [
    check('messages_interaction_size_ck', sql`octet_length(${t.interaction}::text) <= 65536`),
    foreignKey({
      name: 'messages_session_fk',
      columns: [t.organizationId, t.sessionId],
      foreignColumns: [sessions.organizationId, sessions.id],
    }),
    foreignKey({
      name: 'messages_run_fk',
      columns: [t.organizationId, t.runId],
      foreignColumns: [runs.organizationId, runs.id],
    }),
    unique('messages_session_client_msg_uq').on(t.sessionId, t.clientMsgId),
    index('messages_organization_session_idx').on(t.organizationId, t.sessionId, t.createdAt),
  ],
);

export const surfaces = pgTable(
  'surfaces',
  {
    sessionId: text('session_id').primaryKey(),
    organizationId: organizationId(),
    rev: integer('rev').notNull(),
    catalogVersion: text('catalog_version').notNull(),
    document: jsonb('document').$type<Surface>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: 'surfaces_session_fk',
      columns: [t.organizationId, t.sessionId],
      foreignColumns: [sessions.organizationId, sessions.id],
    }),
    index('surfaces_organization_idx').on(t.organizationId),
  ],
);

export const toolExecutions = pgTable(
  'tool_executions',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    runId: text('run_id').notNull(),
    toolCallId: text('tool_call_id').notNull(),
    toolName: text('tool_name').notNull(),
    argsHash: text('args_hash').notNull(),
    argsSummary: jsonb('args_summary').$type<JsonObject>().notNull(),
    status: text('status').$type<'ok' | 'error'>().notNull(),
    datasetId: text('dataset_id'),
    errorCode: text('error_code'),
    durationMs: integer('duration_ms').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'tool_executions_run_fk',
      columns: [t.organizationId, t.runId],
      foreignColumns: [runs.organizationId, runs.id],
    }),
    foreignKey({
      name: 'tool_executions_dataset_fk',
      columns: [t.organizationId, t.datasetId],
      foreignColumns: [datasets.organizationId, datasets.id],
    }),
    index('tool_executions_organization_run_idx').on(t.organizationId, t.runId),
  ],
);

export const actions = pgTable(
  'actions',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    sessionId: text('session_id').notNull(),
    surfaceElementId: text('surface_element_id').notNull(),
    actionId: text('action_id').$type<ActionId>().notNull(),
    args: jsonb('args').$type<JsonObject>().notNull(),
    argsHash: text('args_hash').notNull(),
    requestHash: text('request_hash').notNull(),
    summary: text('summary'),
    targetRef: text('target_ref'),
    amountMinor: bigint('amount_minor', { mode: 'number' }),
    currency: text('currency').$type<CurrencyCode>(),
    requestedBy: text('requested_by')
      .notNull()
      .references(() => user.id),
    status: text('status').$type<ActionStatus>().notNull(),
    attempt: integer('attempt').notNull().default(1),
    denialReason: text('denial_reason').$type<DenialReason>(),
    decisionReason: text('decision_reason'),
    idempotencyKey: text('idempotency_key').notNull(),
    result: jsonb('result').$type<JsonObject>(),
    executedAt: timestamp('executed_at', { withTimezone: true, precision: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: 'actions_session_fk',
      columns: [t.organizationId, t.sessionId],
      foreignColumns: [sessions.organizationId, sessions.id],
    }),
    unique('actions_organization_id_uq').on(t.organizationId, t.id),
    unique('actions_session_idempotency_uq').on(t.organizationId, t.sessionId, t.idempotencyKey),
    uniqueIndex('actions_one_live_offer_uq')
      .on(t.organizationId, t.sessionId, t.actionId, t.argsHash)
      .where(sql`${t.status} in ('executing', 'pending_approval', 'executed')`),
    index('actions_organization_session_created_idx').on(
      t.organizationId,
      t.sessionId,
      t.createdAt,
    ),
    index('actions_organization_target_idx').on(t.organizationId, t.targetRef),
  ],
);

export const approvals = pgTable(
  'approvals',
  {
    id: text('id').primaryKey(),
    organizationId: organizationId(),
    actionRecordId: text('action_record_id').notNull(),
    requiredRole: text('required_role').$type<Role>().notNull(),
    status: text('status').$type<ApprovalStatus>().notNull(),
    decidedBy: text('decided_by').references(() => user.id),
    decidedAt: timestamp('decided_at', { withTimezone: true, precision: 3 }),
    reason: text('reason'),
    expiresAt: timestamp('expires_at', { withTimezone: true, precision: 3 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'approvals_action_fk',
      columns: [t.organizationId, t.actionRecordId],
      foreignColumns: [actions.organizationId, actions.id],
    }),
    unique('approvals_organization_id_uq').on(t.organizationId, t.id),
    unique('approvals_organization_action_uq').on(t.organizationId, t.actionRecordId),
    index('approvals_organization_status_created_idx').on(
      t.organizationId,
      t.status,
      t.createdAt,
      t.id,
    ),
    index('approvals_organization_status_expires_idx').on(t.organizationId, t.status, t.expiresAt),
  ],
);

export const productSchema = {
  organizationSettings,
  cases,
  sessions,
  events,
  datasets,
  datasetRows,
  policyVersions,
  policyClauses,
  auditLog,
  runs,
  messages,
  surfaces,
  toolExecutions,
  actions,
  approvals,
};

export const AUDIT_LOG_TABLE = 'audit_log';
