import type {
  CaseStatus,
  CaseType,
  DatasetColumn,
  JsonObject,
  PolicyLimits,
  PolicyStatus,
} from '@caselens/contracts';
import { sql } from 'drizzle-orm';
import {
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

export const organizationSettings = pgTable('organization_settings', {
  organizationId: organizationId().primaryKey(),
  runMaxSteps: integer('run_max_steps').notNull(),
  runMaxToolCalls: integer('run_max_tool_calls').notNull(),
  runMaxOutputTokens: integer('run_max_output_tokens').notNull(),
  runTimeoutMs: integer('run_timeout_ms').notNull(),
  repairAttempts: integer('repair_attempts').notNull(),
  retentionDays: integer('retention_days').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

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
    actorUserId: text('actor_user_id')
      .notNull()
      .references(() => user.id),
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
};

export const AUDIT_LOG_TABLE = 'audit_log';
