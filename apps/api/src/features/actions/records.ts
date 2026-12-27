import {
  ACTION_ARGS,
  type ActionId,
  type ActionRecord,
  type ActionStatus,
  type JsonObject,
  type Role,
} from '@caselens/contracts';
import type { z } from 'zod';

import { shownMemberName } from '../../platform/member-name';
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
      approval.decidedBy === null
        ? null
        : { userId: approval.decidedBy, name: shownMemberName(deciderName ?? '') },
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
    requestedBy: { userId: row.requestedBy, name: shownMemberName(requesterName) },
    createdAt: row.createdAt.toISOString(),
    executedAt: row.executedAt?.toISOString() ?? null,
    denialReason: row.denialReason,
    decisionReason: row.decisionReason,
    approval: approvalOf(stored),
  };
}

/**
 * A rejected action as a later run is told it (ADR 0013, decision 11). Every field is server data;
 * a person's reason is their own text and reaches the model only inside a data block.
 */
export interface DecisionNote {
  readonly actionId: ActionId;
  readonly summary: string | null;
  readonly status: 'rejected';
  /** `reviewer`: a person rejected the proposal itself, which nobody had requested. */
  readonly rejectedBy: 'approver' | 'requester' | 'reviewer';
  readonly meaning?: string;
  readonly name: string;
  readonly role: Role | null;
  readonly reason: string | null;
  readonly decidedAt: string | null;
}

export function toDecisionNote(stored: StoredAction, role: Role | null): DecisionNote {
  const { row, approval } = stored;
  if (approval === null) {
    return {
      actionId: row.actionId,
      summary: row.summary,
      status: 'rejected',
      rejectedBy: 'reviewer',
      meaning: 'A person rejected this proposal. Nothing was requested and nothing ran.',
      name: stored.requesterName,
      role,
      reason: row.decisionReason,
      decidedAt: row.createdAt.toISOString(),
    };
  }
  const byRequester = approval.decidedBy === row.requestedBy;
  return {
    actionId: row.actionId,
    summary: row.summary,
    status: 'rejected',
    rejectedBy: byRequester ? 'requester' : 'approver',
    name: (byRequester ? stored.requesterName : stored.deciderName) ?? '',
    role,
    reason: byRequester ? row.decisionReason : null,
    decidedAt: approval.decidedAt?.toISOString() ?? null,
  };
}
