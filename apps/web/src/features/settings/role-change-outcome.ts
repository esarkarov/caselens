import { ErrorEnvelope, type Member } from '@caselens/contracts';

import { ApiError, isRequestNotVerified, tooManyRequestsWait } from '@/shared/api-client';
import { ROLE_LABELS } from '@/shared/constants/role-labels';
import type { Tone } from '@/shared/models/tone';

export type RoleChangeOutcome =
  | { readonly kind: 'sending' }
  | { readonly kind: 'changed'; readonly member: Member }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not_verified' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'conflict'; readonly reason: string | null }
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'rate_limited'; readonly wait: string }
  | { readonly kind: 'failed' };

/** What a refusal or failure means; the server's own words for a conflict. */
export function refusedOutcome(error: unknown): RoleChangeOutcome {
  if (!(error instanceof ApiError)) return { kind: 'failed' };
  const wait = tooManyRequestsWait(error);
  if (wait !== null) return { kind: 'rate_limited', wait };
  switch (error.status) {
    case 400:
      return { kind: 'invalid' };
    case 401:
      return { kind: 'signed_out' };
    case 403:
      return isRequestNotVerified(error) ? { kind: 'not_verified' } : { kind: 'forbidden' };
    case 404:
      return { kind: 'gone' };
    case 409: {
      const envelope = ErrorEnvelope.safeParse(error.body);
      return { kind: 'conflict', reason: envelope.success ? envelope.data.error.message : null };
    }
    default:
      return { kind: 'failed' };
  }
}

export function describeRoleChange(outcome: RoleChangeOutcome): string {
  switch (outcome.kind) {
    case 'sending':
      return 'Sending the role change…';
    case 'changed':
      return `Changed. ${outcome.member.name} is now ${ROLE_LABELS[outcome.member.role]}. The new role applies from their next request.`;
    case 'invalid':
      return 'Not changed: the server did not accept this role.';
    case 'forbidden':
      return 'Not changed: your role cannot change roles.';
    case 'not_verified':
      return 'Not changed: this page is out of date. Reload the page, then try again.';
    case 'gone':
      return 'Not changed: this member is not in your organization.';
    case 'conflict':
      return outcome.reason === null
        ? 'Not changed: the server refused this change.'
        : `Not changed: ${outcome.reason}.`;
    case 'signed_out':
      return 'Not changed: you are signed out.';
    case 'rate_limited':
      return `Not changed: too many role changes in a short time. Try again ${outcome.wait}.`;
    case 'failed':
      return 'Not changed, or not known: the server could not answer. The list shows the roles as they are now.';
  }
}

export function toneOfRoleChange(outcome: RoleChangeOutcome): Tone {
  switch (outcome.kind) {
    case 'sending':
      return 'progress';
    case 'changed':
      return 'success';
    case 'invalid':
    case 'forbidden':
    case 'not_verified':
    case 'gone':
    case 'conflict':
    case 'signed_out':
    case 'rate_limited':
    case 'failed':
      return 'problem';
  }
}
