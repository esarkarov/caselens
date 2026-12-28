import {
  ActionId,
  DenialReason,
  RunErrorCode,
  RunStatus,
  type AuditEntry,
  type JsonValue,
} from '@caselens/contracts';

import { ACTION_LABELS, DENIAL_WORDS } from '@/shared/constants/action-words';
import { formatMinor } from '@/shared/utils/money';

const TYPE_WORDS: ReadonlyMap<string, string> = new Map([
  ['run.started', 'Run started'],
  ['run.ended', 'Run ended'],
  ['run.retried', 'Run retried'],
  ['action.requested', 'Action requested'],
  ['action.executed', 'Action executed'],
  ['action.failed', 'Action failed'],
  ['action.denied', 'Action denied'],
  ['action.not_offered', 'Action refused: not offered'],
  ['action.rejected', 'Request rejected by its requester'],
  ['action.declined', 'Proposal rejected'],
  ['approval.requested', 'Approval requested'],
  ['approval.approved', 'Approval granted'],
  ['approval.rejected', 'Approval rejected'],
  ['approval.expired', 'Approval expired'],
  ['approval.refused', 'Approval decision refused'],
  ['member.role_changed', 'Role changed'],
  ['member.role_change_refused', 'Role change refused'],
  ['auth.signed_in', 'Signed in'],
]);

export const AUDIT_TYPES: readonly string[] = [...TYPE_WORDS.keys()];

/** A type the server may add before this page knows it is still named, with its code. */
export const typeWords = (type: string): string =>
  TYPE_WORDS.get(type) ?? `Entry of another kind (${type})`;

const REFUSAL_WORDS: ReadonlyMap<string, string> = new Map([
  ['unknown_surface', 'the case view no longer exists'],
  ['unknown_element', 'the case view has no such card'],
  ['differing_arguments', 'the request differs from what the card offers'],
  ['replay_mismatch', 'the request repeats an earlier one with different content'],
  ['self_approval', 'the approver made the request'],
  ['approver_limit', 'the refunds on the order are above the approver’s limit'],
  ['not_requester', 'only the requester may withdraw a request'],
  ['not_admin', 'only an administrator may change roles'],
  ['last_admin', 'the organization must keep at least one administrator'],
  ['own_role', 'nobody may change their own role'],
]);

export const ERROR_WORDS: Readonly<Record<RunErrorCode, string>> = {
  budget_exceeded: 'the run used up its budget',
  timeout: 'the run took too long',
  tool_failed: 'a lookup failed',
  provider_error: 'the model provider failed',
  surface_invalid: 'the case view was not valid',
  interrupted: 'the run was interrupted',
  internal_error: 'an internal error',
};

/** Every state and phase of a run; a phase has the name of the state it puts the run in. */
const RUN_WORDS: Readonly<Record<RunStatus, string>> = {
  queued: 'waiting to start',
  gathering: 'gathering facts',
  analyzing: 'analyzing the facts',
  composing: 'composing the case view',
  validating: 'checking the case view',
  awaiting_user: 'ready for a person to review',
  completed: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
  interrupted: 'interrupted before it ended',
};

const ROLE_NAMES: ReadonlyMap<string, string> = new Map([
  ['tier1', 'Tier 1'],
  ['tier2', 'Tier 2'],
  ['manager', 'Manager'],
  ['admin', 'Administrator'],
]);

const DECISION_WORDS: ReadonlyMap<string, string> = new Map([
  ['approve', 'approve the request'],
  ['reject', 'reject the request'],
]);

const spaced = (code: string): string => code.replaceAll('_', ' ');

/** Why the server refused or denied something, from the code it recorded. */
export function reasonWords(code: string): string {
  const denial = DenialReason.safeParse(code);
  return denial.success ? DENIAL_WORDS[denial.data] : (REFUSAL_WORDS.get(code) ?? spaced(code));
}

export function actionName(value: JsonValue | undefined): string | null {
  const actionId = ActionId.safeParse(value);
  return actionId.success ? ACTION_LABELS[actionId.data] : null;
}

const roleName = (role: string): string => ROLE_NAMES.get(role) ?? role;

function runWords(code: string): string {
  const status = RunStatus.safeParse(code);
  return status.success ? RUN_WORDS[status.data] : spaced(code);
}

function errorWords(code: string): string {
  const known = RunErrorCode.safeParse(code);
  return known.success ? ERROR_WORDS[known.data] : spaced(code);
}

function limitWords(limits: JsonValue): string | null {
  if (limits === null || typeof limits !== 'object' || Array.isArray(limits)) return null;
  const words = Object.entries(limits).flatMap(([role, minor]) =>
    typeof minor === 'number' ? [`${roleName(role)} ${formatMinor(minor, null)}`] : [],
  );
  return words.length === 0 ? null : words.join(', ');
}

export interface DetailFact {
  readonly label: string;
  readonly value: string;
}

export interface EntryDetails {
  /** For every reader, in words. */
  readonly facts: readonly DetailFact[];
  /** Ids, which only help to find the same record elsewhere. */
  readonly ids: readonly DetailFact[];
}

interface Detail {
  readonly label: string;
  /** Null when the value is not of the kind this detail has; it is then shown as it is. */
  readonly words: (value: JsonValue) => string | null;
  readonly isId?: true;
}

const fromCode =
  (words: (code: string) => string) =>
  (value: JsonValue): string | null =>
    typeof value === 'string' ? words(value) : null;

const id = (label: string): Detail => ({ label, words: fromCode((code) => code), isId: true });

const DETAILS: ReadonlyMap<string, Detail> = new Map<string, Detail>([
  ['actionId', { label: 'Action', words: actionName }],
  [
    'decision',
    { label: 'Decision', words: fromCode((code) => DECISION_WORDS.get(code) ?? spaced(code)) },
  ],
  ['reason', { label: 'Reason', words: fromCode(reasonWords) }],
  [
    'by',
    {
      label: 'Rejected by',
      words: fromCode((code) =>
        code === 'requester' ? 'the person who made the request' : spaced(code),
      ),
    },
  ],
  [
    'stage',
    {
      label: 'Denied',
      words: fromCode((code) =>
        code === 'approval' ? 'when it was approved, not when it was requested' : spaced(code),
      ),
    },
  ],
  ['requiredRole', { label: 'Needed approval by', words: fromCode(roleName) }],
  [
    'committedRefundMinor',
    {
      label: 'Already refunded on the order',
      words: (value) => (typeof value === 'number' ? formatMinor(value, null) : null),
    },
  ],
  ['refundApprovalLimitMinor', { label: 'Limits at that time', words: limitWords }],
  ['from', { label: 'Role before', words: fromCode(roleName) }],
  ['to', { label: 'Role asked for', words: fromCode(roleName) }],
  ['status', { label: 'Result', words: fromCode(runWords) }],
  ['errorCode', { label: 'Error', words: fromCode(errorWords) }],
  ['phase', { label: 'Phase', words: fromCode(runWords) }],
  ['resumedFrom', { label: 'Resumed from', words: fromCode(runWords) }],
  ['approvalId', id('Approval')],
  ['actionRecordId', id('Action record')],
  ['policyVersionId', id('Policy version')],
  ['versionId', id('Policy version')],
]);

const ORDER = [...DETAILS.keys()];

const asItIs = (value: JsonValue): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** `policy` only groups its two parts, so they are told like every other detail. */
function flat(details: AuditEntry['details']): readonly (readonly [string, JsonValue])[] {
  return Object.entries(details).flatMap(([key, value]) =>
    key === 'policy' && value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.entries(value)
      : [[key, value] as const],
  );
}

const place = (key: string): number => (DETAILS.has(key) ? ORDER.indexOf(key) : ORDER.length);

/**
 * What the server recorded with an entry, in words. A detail or a value without words here is shown
 * as it is stored, never left out; `null` means that nothing was recorded.
 */
export function entryDetails({ details }: Pick<AuditEntry, 'details'>): EntryDetails {
  const facts: DetailFact[] = [];
  const ids: DetailFact[] = [];
  const recorded = [...flat(details)].sort(([a], [b]) => place(a) - place(b));
  for (const [key, value] of recorded) {
    if (value === null) continue;
    const known = DETAILS.get(key);
    (known?.isId === true ? ids : facts).push({
      label: known?.label ?? spaced(key),
      value: known?.words(value) ?? asItIs(value),
    });
  }
  return { facts, ids };
}
