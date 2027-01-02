import {
  ApiContractError,
  ApiError,
  deniedReasonOf,
  isRequestNotVerified,
  tooManyRequestsWait,
  unavailableOf,
} from '@/shared/api-client';

import type { DecisionOutcome } from '../models/decision-outcome';

/** Maps a failed decision; a `409` needs a fresh read of the request to say what happened. */
export function classifyDecisionError(error: unknown): DecisionOutcome | 'conflict' {
  if (error instanceof ApiContractError) return { kind: 'server_error' };
  if (!(error instanceof ApiError)) return { kind: 'unreached' };
  const wait = tooManyRequestsWait(error);
  if (wait !== null) return { kind: 'rate_limited', wait };
  // No decision raises a 503 of its own, so none proves that nothing was written.
  if (unavailableOf(error) !== null) return { kind: 'result_not_known' };
  if (error.status >= 500) return { kind: 'server_error' };
  switch (error.status) {
    case 400:
      return { kind: 'invalid' };
    case 401:
      return { kind: 'signed_out' };
    case 403: {
      if (isRequestNotVerified(error)) return { kind: 'not_verified' };
      if (error.code !== 'action_denied') return { kind: 'forbidden' };
      const reason = deniedReasonOf(error.body);
      return reason === 'self_approval' || reason === 'approver_limit'
        ? { kind: reason }
        : { kind: 'refused' };
    }
    case 404:
      return { kind: 'gone' };
    case 409:
      return 'conflict';
    default:
      return { kind: 'unreached' };
  }
}
