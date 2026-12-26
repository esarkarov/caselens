import { z } from 'zod';

import { ActionStatus, ApprovalStatus } from './actions';
import { ActionRecordId, ApprovalId, DatasetId, RunId } from './ids';
import { ActionId } from './interactions';
import { ReadToolResult, RunErrorCode, RunPhase, ToolName } from './runs';
import { ElementId, Surface, SurfacePatch } from './surface';

const Rev = z.number().int().nonnegative();
const ToolCallId = z.string().min(1).max(128);
const Summary = z.string().max(500);

export const RunStartedPayload = z.strictObject({ runId: RunId });
export const RunPhasePayload = z.strictObject({
  runId: RunId,
  phase: RunPhase,
  label: z.string().min(1).max(120),
});
export const TextDeltaPayload = z.strictObject({ runId: RunId, text: z.string().min(1) });
export const ToolStartedPayload = z.strictObject({
  runId: RunId,
  toolCallId: ToolCallId,
  tool: ToolName,
});
export const ToolFinishedPayload = z.strictObject({
  runId: RunId,
  toolCallId: ToolCallId,
  tool: ToolName,
  ok: z.boolean(),
  datasetId: DatasetId.optional(),
  rowCount: z.number().int().min(0).optional(),
  /** How many rows the agent received; absent in events stored before M13b. */
  previewRows: z.number().int().min(0).optional(),
  cutColumns: ReadToolResult.shape.cutColumns,
  summary: Summary,
});
/** Who made a view: the server sets it, never the model, a tool result or a request. */
export const SurfaceOrigin = z.enum([
  'agent',
  'template_model_off',
  'template_view_failed',
  'unknown',
]);
export type SurfaceOrigin = z.infer<typeof SurfaceOrigin>;

export const SurfaceSnapshotPayload = z.strictObject({
  rev: Rev,
  surface: Surface,
  origin: SurfaceOrigin.optional(),
});
export const SurfacePatchPayload = z.strictObject({ rev: Rev, patch: SurfacePatch });
export const RunFinishedPayload = z.strictObject({
  runId: RunId,
  status: z.enum(['awaiting_user', 'completed']),
});
export const RunErrorPayload = z.strictObject({
  runId: RunId,
  code: RunErrorCode,
  message: Summary,
});
export const RunCancelledPayload = z.strictObject({ runId: RunId });

export const EVENT_PAYLOADS = {
  'run.started': RunStartedPayload,
  'run.phase': RunPhasePayload,
  'text.delta': TextDeltaPayload,
  'tool.started': ToolStartedPayload,
  'tool.finished': ToolFinishedPayload,
  'surface.snapshot': SurfaceSnapshotPayload,
  'surface.patch': SurfacePatchPayload,
  'run.finished': RunFinishedPayload,
  'run.error': RunErrorPayload,
  'run.cancelled': RunCancelledPayload,
  'action.result': z.strictObject({
    actionRecordId: ActionRecordId,
    elementId: ElementId,
    actionId: ActionId,
    status: ActionStatus,
  }),
  'approval.updated': z.strictObject({
    approvalId: ApprovalId,
    actionRecordId: ActionRecordId,
    status: ApprovalStatus,
  }),
} as const;

export type ServerEventType = keyof typeof EVENT_PAYLOADS;
export type ServerEventPayload<T extends ServerEventType> = z.infer<(typeof EVENT_PAYLOADS)[T]>;

const eventOf = <T extends ServerEventType>(type: T) =>
  z.strictObject({ type: z.literal(type), payload: EVENT_PAYLOADS[type] });

export const ServerEvent = z.discriminatedUnion('type', [
  eventOf('run.started'),
  eventOf('run.phase'),
  eventOf('text.delta'),
  eventOf('tool.started'),
  eventOf('tool.finished'),
  eventOf('surface.snapshot'),
  eventOf('surface.patch'),
  eventOf('run.finished'),
  eventOf('run.error'),
  eventOf('run.cancelled'),
  eventOf('action.result'),
  eventOf('approval.updated'),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;
