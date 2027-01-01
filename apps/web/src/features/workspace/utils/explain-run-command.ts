import { RESULT_NOT_KNOWN, SERVER_ERROR_NOT_KNOWN } from '@/shared/constants/result-not-known';
import type { Tone } from '@/shared/models/tone';

import type { RunCommandProblem } from '../models/run-command-problem';
import { describeRunCap } from './explain-run-cap';

/** A `warning` is a result that nobody knows; it is never called a failure. */
export function toneOfRunCommandProblem({ kind }: RunCommandProblem): Tone {
  switch (kind) {
    case 'result_not_known':
    case 'server_error':
    case 'unreached':
      return 'warning';
    case 'run_changed':
    case 'signed_out':
      return 'progress';
    case 'run_cap':
    case 'rate_limited':
    case 'prices_not_set':
    case 'unavailable_not_started':
    case 'not_verified':
    case 'refused':
      return 'problem';
  }
}

export function describeRunCommandProblem(problem: RunCommandProblem): string {
  switch (problem.kind) {
    case 'run_cap':
      return describeRunCap(problem.reached);
    case 'rate_limited':
      return `Not started: too many requests in a short time, so the server did nothing. Try again ${problem.wait}.`;
    case 'prices_not_set':
      return 'Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model.';
    case 'unavailable_not_started':
      return 'Not started: the server is unavailable right now. Nothing was started. If this continues, ask an administrator.';
    case 'result_not_known':
      return RESULT_NOT_KNOWN;
    case 'run_changed':
      return 'The run changed in the meantime.';
    case 'signed_out':
      return 'You are signed out.';
    case 'not_verified':
      return 'Not done: this page is out of date. Reload the page, then try again.';
    case 'server_error':
      return SERVER_ERROR_NOT_KNOWN;
    case 'refused':
      return 'That did not work. Try again.';
    case 'unreached':
      return 'No answer from the server, so the result is not known. Check the case before you try again.';
  }
}
