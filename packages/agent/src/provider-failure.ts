import { APICallError, RetryError } from 'ai';

const ERROR_TYPE = /^[a-z][a-z0-9_]{0,63}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

export const PROVIDER_FAILURE_REASONS = [
  'tool_choice',
  'thinking_replay',
  'max_tokens',
  'thinking',
  'sampling',
  'schema',
  'prefill',
  'context_window',
  'credit',
  'other',
] as const;
export type ProviderFailureReason = (typeof PROVIDER_FAILURE_REASONS)[number];

/** Checked in order; the first match names the reason. Only the reason leaves this module. */
const REASON_PATTERNS: readonly (readonly [ProviderFailureReason, RegExp])[] = [
  ['tool_choice', /tool_choice/i],
  ['thinking_replay', /signature|different conversation|cannot be modified/i],
  ['max_tokens', /max_tokens/i],
  ['thinking', /thinking/i],
  ['sampling', /\b(?:temperature|top_p|top_k)\b/i],
  ['schema', /schema/i],
  ['prefill', /prefill|final assistant|end with a user/i],
  ['context_window', /prompt is too long|context window/i],
  ['credit', /credit balance|billing/i],
];

/**
 * What the agent keeps of a provider failure: the status code, the provider's error type, its
 * request id and a reason from `PROVIDER_FAILURE_REASONS`, chosen by matching the provider's
 * message. The message itself, the request body and the response body can hold prompts, case data
 * and customer text, so they never leave this package.
 */
export class ProviderFailure extends Error {
  override readonly name = 'ProviderFailure';
  readonly providerStatus?: number;
  readonly providerErrorType?: string;
  readonly providerRequestId?: string;
  readonly providerReason: ProviderFailureReason;

  constructor(error: unknown) {
    super('The model provider returned an error');
    const call = APICallError.isInstance(error)
      ? error
      : RetryError.isInstance(error) && APICallError.isInstance(error.lastError)
        ? error.lastError
        : undefined;
    this.providerReason = call === undefined ? 'other' : reasonOf(call);
    if (call === undefined) return;
    const status = call.statusCode;
    if (Number.isInteger(status) && status !== undefined && status >= 100 && status <= 599) {
      this.providerStatus = status;
    }
    const type = errorTypeOf(call.data);
    if (type !== undefined) this.providerErrorType = type;
    const requestId = call.responseHeaders?.['request-id'];
    if (requestId !== undefined && REQUEST_ID.test(requestId)) this.providerRequestId = requestId;
  }
}

function reasonOf(call: APICallError): ProviderFailureReason {
  const text = [errorMessageOf(call.data), call.message, call.responseBody ?? ''].join('\n');
  return REASON_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other';
}

function errorOf(data: unknown): object | undefined {
  if (typeof data !== 'object' || data === null || !('error' in data)) return undefined;
  const { error } = data;
  return typeof error === 'object' && error !== null ? error : undefined;
}

function errorMessageOf(data: unknown): string {
  const error = errorOf(data);
  if (error === undefined || !('message' in error)) return '';
  return typeof error.message === 'string' ? error.message : '';
}

function errorTypeOf(data: unknown): string | undefined {
  const error = errorOf(data);
  if (error === undefined || !('type' in error)) return undefined;
  const { type } = error;
  return typeof type === 'string' && ERROR_TYPE.test(type) ? type : undefined;
}
