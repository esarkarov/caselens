import { ROLE_LABELS } from '@/shared/constants/role-labels';
import type { NoticeTone } from '@/shared/models/tone';

import type { RoleChangeOutcome } from '../models/role-change-outcome';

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
      return 'The server could not answer, so it is not known whether the role was changed. The list shows the roles as they are now.';
  }
}

export function toneOfRoleChange(outcome: RoleChangeOutcome): NoticeTone {
  switch (outcome.kind) {
    case 'sending':
      return 'sending';
    case 'changed':
      return 'success';
    case 'invalid':
    case 'forbidden':
    case 'not_verified':
    case 'gone':
    case 'conflict':
    case 'signed_out':
    case 'rate_limited':
      return 'problem';
    case 'failed':
      return 'warning';
  }
}
