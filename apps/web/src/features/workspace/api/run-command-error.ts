import {
  ApiContractError,
  ApiError,
  getUnavailability,
  isRateLimited,
  isRequestNotVerified,
} from '@/shared/api';
import { describeWaitingTime } from '@/shared/utils/waiting-time';

import type { RunCommand, RunCommandProblem } from '../models/run-command-problem';
import { runCapReached } from './run-cap-answer';

export function runCommandProblem(error: unknown, command: RunCommand): RunCommandProblem {
  if (!(error instanceof ApiError)) {
    // An answer that breaks the contract came after the server had accepted the command.
    return { kind: error instanceof ApiContractError ? 'server_error' : 'unreached' };
  }
  const reached = runCapReached(error);
  if (reached !== null) return { kind: 'run_cap', reached };
  if (isRateLimited(error)) {
    return { kind: 'rate_limited', wait: describeWaitingTime(error.retryAfterSeconds) };
  }
  const unavailable = getUnavailability(error);
  if (unavailable !== null) {
    // A run start answers its own 503 before it stores anything; a cancel never raises one.
    if (unavailable !== 'reported' || command === 'cancel') return { kind: 'result_not_known' };
    return {
      kind: error.reason === 'prices_not_set' ? 'prices_not_set' : 'unavailable_not_started',
    };
  }
  if (error.code === 'conflict') return { kind: 'run_changed' };
  if (error.status === 401) return { kind: 'signed_out' };
  if (isRequestNotVerified(error)) return { kind: 'not_verified' };
  return { kind: error.status >= 500 ? 'server_error' : 'refused' };
}
