import { randomUUID } from 'node:crypto';

import { APICallError, RetryError } from 'ai';
import { describe, expect, it } from 'vitest';

import { PROVIDER_FAILURE_REASONS, ProviderFailure } from './provider-failure';

const failureOf = (message: string, statusCode = 400) =>
  new APICallError({
    message,
    url: 'https://provider.test/v1/messages',
    requestBodyValues: {},
    statusCode,
    data: { type: 'error', error: { type: 'invalid_request_error', message } },
    isRetryable: false,
  });

describe('provider failure reason', () => {
  it.each([
    ['tool_choice: type "tool" and "any" are not supported for this model.', 'tool_choice'],
    ['"thinking.type.disabled" is not supported for this model.', 'thinking'],
    ['"thinking.type.enabled" is not supported for this model.', 'thinking'],
    ['messages.3.content.0: Invalid `signature` in `thinking` block', 'thinking_replay'],
    ['The thinking block is bound to a different conversation.', 'thinking_replay'],
    ['temperature is not supported for this model.', 'sampling'],
    ['top_p: Extra inputs are not permitted', 'sampling'],
    ['tools.0.custom.input_schema: JSON schema is invalid', 'schema'],
    ['max_tokens: 200000 > 128000, which is the maximum allowed', 'max_tokens'],
    ['This model does not support assistant message prefill.', 'prefill'],
    ['prompt is too long: 210000 tokens > 200000 maximum', 'context_window'],
    ['Your credit balance is too low to access the Anthropic API.', 'credit'],
    ['Overloaded', 'other'],
  ])('names %j as %s', (message, reason) => {
    expect(new ProviderFailure(failureOf(message)).providerReason).toBe(reason);
  });

  it('reads the last attempt of a retried call and calls anything else other', () => {
    const retried = new RetryError({
      message: 'Failed after 2 attempts',
      reason: 'maxRetriesExceeded',
      errors: [failureOf('Overloaded', 529), failureOf('tool_choice: type "any"')],
    });

    expect(new ProviderFailure(retried).providerReason).toBe('tool_choice');
    expect(new ProviderFailure(new Error('tool_choice')).providerReason).toBe('other');
    expect(new ProviderFailure('tool_choice').providerReason).toBe('other');
  });

  it('keeps only a listed reason and none of the provider text that chose it', () => {
    const planted = `planted-${randomUUID()} the customer wrote this`;
    const failure = new ProviderFailure(
      failureOf(`tool_choice: type "any" is not supported. ${planted}`),
    );

    expect(failure.providerReason).toBe('tool_choice');
    expect(PROVIDER_FAILURE_REASONS).toContain(failure.providerReason);
    const kept = JSON.stringify({ failure, own: Object.entries(failure) });
    expect(kept).not.toContain('planted-');
    expect(kept).not.toContain('not supported');
    expect(String(failure.stack)).not.toContain('planted-');
  });
});
