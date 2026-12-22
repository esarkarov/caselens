import { APICallError, RetryError } from 'ai';

const ERROR_TYPE = /^[a-z][a-z0-9_]{0,63}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * What the agent keeps of a provider failure: the status code, the provider's error type and its
 * request id. The provider's message, the request body and the response body can hold prompts,
 * case data and customer text, so they never leave this package.
 */
export class ProviderFailure extends Error {
  override readonly name = 'ProviderFailure';
  readonly providerStatus?: number;
  readonly providerErrorType?: string;
  readonly providerRequestId?: string;

  constructor(error: unknown) {
    super('The model provider returned an error');
    const call = APICallError.isInstance(error)
      ? error
      : RetryError.isInstance(error) && APICallError.isInstance(error.lastError)
        ? error.lastError
        : undefined;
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

function errorTypeOf(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('error' in data)) return undefined;
  const { error } = data;
  if (typeof error !== 'object' || error === null || !('type' in error)) return undefined;
  const { type } = error;
  return typeof type === 'string' && ERROR_TYPE.test(type) ? type : undefined;
}
