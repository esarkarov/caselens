import {
  ActionId,
  CURRENCY_MINOR_DIGITS,
  DenialReason,
  type AuditEntry,
  type JsonValue,
  type RunErrorCode,
} from '@caselens/contracts';

import { ACTION_LABELS, DENIAL_WORDS } from '@/shared/lib/action-words';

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

const ROLE_NAMES: ReadonlyMap<string, string> = new Map([
  ['tier1', 'Tier 1'],
  ['tier2', 'Tier 2'],
  ['manager', 'Manager'],
  ['admin', 'Administrator'],
]);

const spaced = (code: string): string => code.replaceAll('_', ' ');

const minorAmount = (minor: number): string =>
  (minor / 10 ** CURRENCY_MINOR_DIGITS).toFixed(CURRENCY_MINOR_DIGITS);

/** Why the server refused or denied something, from the code it recorded. */
export function reasonWords(code: string): string {
  const denial = DenialReason.safeParse(code);
  return denial.success ? DENIAL_WORDS[denial.data] : (REFUSAL_WORDS.get(code) ?? spaced(code));
}

export function actionName(value: JsonValue | undefined): string | null {
  const actionId = ActionId.safeParse(value);
  return actionId.success ? ACTION_LABELS[actionId.data] : null;
}

function limitWords(policy: JsonValue): string | null {
  if (policy === null || typeof policy !== 'object' || Array.isArray(policy)) return null;
  const limits = policy.refundApprovalLimitMinor;
  if (limits === null || typeof limits !== 'object' || Array.isArray(limits)) return null;
  const words = Object.entries(limits).flatMap(([role, minor]) =>
    typeof minor === 'number' ? [`${ROLE_NAMES.get(role) ?? role} ${minorAmount(minor)}`] : [],
  );
  return words.length === 0 ? null : words.join(', ');
}

export interface DetailFact {
  readonly label: string;
  readonly value: string;
}

/** What the server recorded with an entry, in words. A key without words here is left out. */
export function detailFacts({ details }: Pick<AuditEntry, 'details'>): readonly DetailFact[] {
  const facts: DetailFact[] = [];
  const add = (label: string, value: string | null) => {
    if (value !== null) facts.push({ label, value });
  };
  const text = (key: string) => {
    const value = details[key];
    return typeof value === 'string' ? value : null;
  };
  const map = (value: string | null, words: (code: string) => string) =>
    value === null ? null : words(value);

  add('Action', actionName(details.actionId));
  add('Decision', map(text('decision'), spaced));
  add('Reason', map(text('reason'), reasonWords));
  add(
    'Needed approval by',
    map(text('requiredRole'), (role) => ROLE_NAMES.get(role) ?? role),
  );
  const committed = details.committedRefundMinor;
  add(
    'Already refunded on the order',
    typeof committed === 'number' ? minorAmount(committed) : null,
  );
  add('Limits at that time', details.policy === undefined ? null : limitWords(details.policy));
  const roleName = (role: string) => ROLE_NAMES.get(role) ?? role;
  add('Role before', map(text('from'), roleName));
  add('Role asked for', map(text('to'), roleName));
  add('Result', map(text('status'), spaced));
  add('Error', map(text('errorCode'), spaced));
  add('Phase', map(text('phase'), spaced));
  add('Resumed from', map(text('resumedFrom'), spaced));
  return facts;
}
