import { describe, expect, it } from 'vitest';

import type { RunCommandProblem } from '../models/run-command-problem';
import { describeRunCommandProblem } from './explain-run-command';

describe('describeRunCommandProblem', () => {
  it.each<[RunCommandProblem, string]>([
    [
      { kind: 'run_cap', reached: { cap: 'daily_runs', opensAt: null } },
      'Not started: your organization has reached its daily limit of agent runs, so no run was started. Runs can start again after midnight UTC.',
    ],
    [
      { kind: 'rate_limited', wait: 'in 45 seconds' },
      'Not started: too many requests in a short time, so the server did nothing. Try again in 45 seconds.',
    ],
    [
      { kind: 'prices_not_set' },
      'Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model.',
    ],
    [
      { kind: 'unavailable_not_started' },
      'Not started: the server is unavailable right now. Nothing was started. If this continues, ask an administrator.',
    ],
    [
      { kind: 'result_not_known' },
      'The server is unavailable right now, so the result is not known. Check the case before you try again.',
    ],
    [{ kind: 'run_changed' }, 'The run changed in the meantime.'],
    [{ kind: 'signed_out' }, 'You are signed out.'],
    [
      { kind: 'not_verified' },
      'Not done: this page is out of date. Reload the page, then try again.',
    ],
    [
      { kind: 'server_error' },
      'The server had an error, so the result is not known. Check the case before you try again.',
    ],
    [{ kind: 'refused' }, 'That did not work. Try again.'],
    [
      { kind: 'unreached' },
      'No answer from the server, so the result is not known. Check the case before you try again.',
    ],
  ])('says for %o: %s', (problem, words) => {
    expect(describeRunCommandProblem(problem)).toBe(words);
  });
});
