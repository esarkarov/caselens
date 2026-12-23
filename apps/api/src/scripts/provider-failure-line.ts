import type { AgentRunner } from '@caselens/agent';

import { describeFailure, type FailureFields } from '../platform/logging';

/** Passes every phase through and keeps what `describeFailure` allows of each failure. */
export function recordingFailures(runner: AgentRunner, failures: FailureFields[]): AgentRunner {
  return {
    model: runner.model,
    createSession(input) {
      const session = runner.createSession(input);
      return {
        runPhase: (request) =>
          session.runPhase(request).catch((error: unknown) => {
            failures.push(describeFailure(error));
            throw error;
          }),
      };
    },
  };
}

const shown = (value: string | number | undefined): string =>
  value === undefined ? 'unknown' : String(value);

export function providerFailureLine(failure: FailureFields | undefined): string {
  if (failure?.causeName !== 'ProviderFailure') return 'provider failure: none';
  return [
    `provider failure: status ${shown(failure.providerStatus)}`,
    `type ${shown(failure.providerErrorType)}`,
    `reason ${shown(failure.providerReason)}`,
    `request id ${shown(failure.providerRequestId)}`,
  ].join(', ');
}
