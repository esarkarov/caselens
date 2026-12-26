import { z } from 'zod';

import { DatasetColumn, JsonObject } from './datasets';
import { DatasetId } from './ids';

export const RUN_STATUSES = [
  'queued',
  'gathering',
  'analyzing',
  'composing',
  'validating',
  'awaiting_user',
  'completed',
  'failed',
  'cancelled',
  'interrupted',
] as const;

export const RunStatus = z.enum(RUN_STATUSES);
export type RunStatus = z.infer<typeof RunStatus>;

export const ACTIVE_RUN_STATUSES = [
  'queued',
  'gathering',
  'analyzing',
  'composing',
  'validating',
] as const satisfies readonly RunStatus[];

export const TERMINAL_RUN_STATUSES = [
  'completed',
  'failed',
  'cancelled',
] as const satisfies readonly RunStatus[];

export const RunPhase = z.enum(['gathering', 'analyzing', 'composing', 'validating']);
export type RunPhase = z.infer<typeof RunPhase>;

export const AgentPhase = z.enum(['gathering', 'analyzing', 'composing']);
export type AgentPhase = z.infer<typeof AgentPhase>;

export const RunErrorCode = z.enum([
  'budget_exceeded',
  'timeout',
  'tool_failed',
  'provider_error',
  'surface_invalid',
  'interrupted',
  'internal_error',
]);
export type RunErrorCode = z.infer<typeof RunErrorCode>;

export const RunBudgets = z.strictObject({
  maxSteps: z.number().int().positive(),
  maxToolCalls: z.number().int().positive(),
  maxOutputTokens: z.number().int().positive(),
  timeoutMs: z.number().int().positive(),
  repairAttempts: z.number().int().min(0),
});
export type RunBudgets = z.infer<typeof RunBudgets>;

export const READ_TOOLS = [
  'getCase',
  'getOrder',
  'getShipmentEvents',
  'getCustomerHistory',
  'searchPolicy',
] as const;
export const UI_TOOLS = ['publishSurface', 'patchSurface'] as const;

export const ReadToolName = z.enum(READ_TOOLS);
export type ReadToolName = z.infer<typeof ReadToolName>;

export const ToolName = z.enum([...READ_TOOLS, ...UI_TOOLS]);
export type ToolName = z.infer<typeof ToolName>;

export const PHASE_TOOLS: Readonly<Record<AgentPhase, readonly ToolName[]>> = Object.freeze({
  gathering: READ_TOOLS,
  analyzing: [],
  composing: UI_TOOLS,
});

export const READ_PREVIEW_MAX_ROWS = 20;

export const ReadToolResult = z.strictObject({
  datasetId: DatasetId,
  /** Every stored row, not only those of the preview. */
  rowCount: z.number().int().min(0),
  columns: z.array(DatasetColumn),
  preview: z.array(JsonObject).max(READ_PREVIEW_MAX_ROWS),
  /** Absent when the preview is none of these, such as a clause left out between two others. */
  previewPart: z.enum(['all', 'newest', 'first']).optional(),
  /** The columns in which the preview holds a cut text; absent when nothing was cut. */
  cutColumns: z.array(z.string().min(1).max(64)).min(1).max(20).optional(),
});
export type ReadToolResult = z.infer<typeof ReadToolResult>;

export const TabularData = z.strictObject({
  columns: z.array(DatasetColumn),
  rows: z.array(JsonObject),
});
export type TabularData = z.infer<typeof TabularData>;

export const MAX_SURFACE_ISSUES = 20;

export const SurfaceIssue = z.strictObject({
  path: z.string().max(200),
  code: z.string().max(64),
  message: z.string().max(300),
});
export type SurfaceIssue = z.infer<typeof SurfaceIssue>;

export const SurfaceToolResult = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), rev: z.number().int().nonnegative() }),
  z.strictObject({
    ok: z.literal(false),
    issues: z.array(SurfaceIssue).min(1).max(MAX_SURFACE_ISSUES),
  }),
]);
export type SurfaceToolResult = z.infer<typeof SurfaceToolResult>;

export const ToolErrorCode = z.enum([
  'tool_not_allowed',
  'invalid_input',
  'tool_error',
  'surface_invalid',
]);
export type ToolErrorCode = z.infer<typeof ToolErrorCode>;

export const MessageRole = z.enum(['user', 'agent']);
export type MessageRole = z.infer<typeof MessageRole>;

export const RunUsage = z.strictObject({
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
});
export type RunUsage = z.infer<typeof RunUsage>;
