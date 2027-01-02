import { DenialReason } from '@caselens/contracts';

import {
  ApiContractError,
  ApiError,
  getDenialReason,
  getUnavailability,
  isRateLimited,
  isRequestNotVerified,
} from '@/shared/api';
import { describeWaitingTime } from '@/shared/utils/waiting-time';

import type { Outcome } from '../models/command-outcome';
import { runCapReached } from './run-cap-answer';

function denialReasonOf(error: ApiError): DenialReason | null {
  const reason = DenialReason.safeParse(getDenialReason(error));
  return reason.success ? reason.data : null;
}

/** Maps a failed command; a `409` needs a fresh read of the session to say what changed. */
export function errorOutcome(error: unknown, route: 'action' | 'agent'): Outcome | 'conflict' {
  if (error instanceof ApiContractError) return { kind: 'server_error' };
  if (!(error instanceof ApiError)) return { kind: 'unreached' };
  const reached = runCapReached(error);
  if (reached !== null) return { kind: 'run_cap', reached };
  if (isRateLimited(error)) {
    return { kind: 'rate_limited', wait: describeWaitingTime(error.retryAfterSeconds) };
  }
  const unavailable = getUnavailability(error);
  // Only the agent route's own 503 comes before anything is stored; an action's 503 proves nothing.
  if (unavailable !== null) {
    if (unavailable !== 'reported' || route !== 'agent') return { kind: 'result_not_known' };
    return error.reason === 'prices_not_set'
      ? { kind: 'prices_not_set' }
      : { kind: 'unavailable_not_sent' };
  }
  if (error.status >= 500) return { kind: 'server_error' };
  switch (error.status) {
    case 401:
      return { kind: 'signed_out' };
    case 403:
      if (isRequestNotVerified(error)) return { kind: 'not_verified' };
      return error.code === 'action_denied'
        ? { kind: 'denied', reason: denialReasonOf(error) }
        : { kind: 'forbidden' };
    case 404:
      return { kind: 'gone' };
    case 400:
      return route === 'action' ? { kind: 'changed' } : { kind: 'agent_invalid' };
    case 409:
      return 'conflict';
    default:
      return { kind: 'unreached' };
  }
}
