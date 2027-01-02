import { ErrorEnvelope } from '@caselens/contracts';

import { ApiError, isRateLimited, isRequestNotVerified } from '@/shared/api';
import { describeWaitingTime } from '@/shared/utils/waiting-time';

import type { RoleChangeOutcome } from '../models/role-change-outcome';

/** What a refusal or failure means; the server's own words for a conflict. */
export function refusedOutcome(error: unknown): RoleChangeOutcome {
  if (!(error instanceof ApiError)) return { kind: 'failed' };
  if (isRateLimited(error)) {
    return { kind: 'rate_limited', wait: describeWaitingTime(error.retryAfterSeconds) };
  }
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
