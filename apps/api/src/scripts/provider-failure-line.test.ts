import { randomUUID } from 'node:crypto';

import {
  AgentRunError,
  type AgentRunner,
  type AgentSessionInput,
  type PhaseRequest,
} from '@caselens/agent';
import { describe, expect, it } from 'vitest';

import type { FailureFields } from '../platform/logging';
import { providerFailureLine, recordingFailures } from './provider-failure-line';

const PLANTED = `planted-${randomUUID()} my parcel never came`;

function failingRunner(cause: Error): AgentRunner {
  return {
    model: 'mock:failing',
    createSession: () => ({
      runPhase: () =>
        Promise.reject(new AgentRunError('provider_error', 'The model provider failed', { cause })),
    }),
  };
}

const input = {} as AgentSessionInput;
const request: PhaseRequest = {
  phase: 'composing',
  tools: [],
  limits: { maxSteps: 1, maxInputTokens: 1, maxOutputTokens: 1 },
};

describe('provider failure line of agent:smoke', () => {
  it('prints the status, type, reason and request id and none of the provider text', async () => {
    const requestId = `req_${randomUUID().replaceAll('-', '')}`;
    const cause = Object.assign(new Error(PLANTED), {
      name: 'ProviderFailure',
      providerStatus: 400,
      providerErrorType: 'invalid_request_error',
      providerRequestId: requestId,
      providerReason: 'tool_choice',
      responseBody: PLANTED,
    });
    const failures: FailureFields[] = [];
    const session = recordingFailures(failingRunner(cause), failures).createSession(input);

    await expect(session.runPhase(request)).rejects.toBeInstanceOf(AgentRunError);

    const line = providerFailureLine(failures.at(-1));
    expect(line).toBe(
      `provider failure: status 400, type invalid_request_error, reason tool_choice, request id ${requestId}`,
    );
    expect(JSON.stringify(failures)).not.toContain('planted-');
  });

  it('says none when no provider failure ended the run', async () => {
    const failures: FailureFields[] = [];
    const session = recordingFailures(failingRunner(new Error(PLANTED)), failures).createSession(
      input,
    );

    await expect(session.runPhase(request)).rejects.toBeInstanceOf(AgentRunError);

    expect(providerFailureLine(failures.at(-1))).toBe('provider failure: none');
    expect(providerFailureLine(undefined)).toBe('provider failure: none');
  });
});
