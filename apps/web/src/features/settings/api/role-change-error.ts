import { ErrorEnvelope } from '@caselens/contracts';

import { ApiError, isRequestNotVerified, tooManyRequestsWait } from '@/shared/api-client';

import type { RoleChangeOutcome } from '../models/role-change-outcome';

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
