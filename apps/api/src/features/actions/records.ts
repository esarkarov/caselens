import {
  ACTION_ARGS,
  type ActionRecord,
  type ActionStatus,
  type JsonObject,
} from '@caselens/contracts';
import type { z } from 'zod';

import type { ActionRow, StoredAction } from './repository';

export interface ActionResult {
  readonly status: 200 | 202;
  readonly action: ActionRecord;
}

/** `202` while the action is still pending approval or executing, `200` once it is settled. */
export const answerStatus = (status: ActionStatus): 200 | 202 =>
  status === 'executing' || status === 'pending_approval' ? 202 : 200;

function projectArgs(actionId: ActionRow['actionId'], args: unknown): JsonObject {
  const schema: z.ZodType<JsonObject> = ACTION_ARGS[actionId];
  const parsed = schema.safeParse(args);
  return parsed.success ? parsed.data : {};
}

function approvalOf({ approval, deciderName }: StoredAction): ActionRecord['approval'] {
  if (approval === null) return null;
  return {
    id: approval.id,
    requiredRole: approval.requiredRole,
    status: approval.status,
    expiresAt: approval.expiresAt.toISOString(),
    decidedBy:
      approval.decidedBy === null ? null : { userId: approval.decidedBy, name: deciderName ?? '' },
    decidedAt: approval.decidedAt?.toISOString() ?? null,
    reason: approval.reason,
  };
}

/** Maps a stored action to its contract record; keys, hashes, attempt and result stay inside. */
export function toRecord(stored: StoredAction): ActionRecord {
  const { row, requesterName } = stored;
  return {
    id: row.id,
    sessionId: row.sessionId,
    elementId: row.surfaceElementId,
    actionId: row.actionId,
    args: projectArgs(row.actionId, row.args),
    status: row.status,
    summary: row.summary,
    requestedBy: { userId: row.requestedBy, name: requesterName },
    createdAt: row.createdAt.toISOString(),
    executedAt: row.executedAt?.toISOString() ?? null,
    denialReason: row.denialReason,
    decisionReason: row.decisionReason,
    approval: approvalOf(stored),
  };
}
