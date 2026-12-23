import { ErrorEnvelope, type ErrorCode, type ErrorIssue } from '@caselens/contracts';
import axios, {
  AxiosHeaders,
  isAxiosError,
  type AxiosRequestConfig,
  type AxiosResponse,
} from 'axios';

import { ApiContractError, type ApiPath } from './contract-error';

export { ApiContractError, type ApiPath } from './contract-error';
export { deniedReasonOf } from './denied-reason';
export { tooManyRequestsWait } from './too-many-requests';

export const API_BASE_PATH = '/api/v1';

export type ResponseParser<T> = (body: unknown) => T;

export interface ResponseSchema<T> {
  parse(input: unknown): T;
}

export type ApiSendMethod = 'POST' | 'PATCH';

/** `Retry-After` in whole seconds, as the API sends it; any other form counts as unknown. */
function secondsOf(header: unknown): number | null {
  return typeof header === 'string' && /^\d{1,7}$/.test(header) ? Number(header) : null;
}

export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly code: ErrorCode | null;
  readonly issues: readonly ErrorIssue[];

  constructor(
    readonly status: number,
    readonly body: unknown,
    /** How long the server asked to wait before trying again, when it said so. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`API request failed with status ${String(status)}`);
    const envelope = ErrorEnvelope.safeParse(body);
    this.code = envelope.success ? envelope.data.error.code : null;
    this.issues = envelope.success ? (envelope.data.error.issues ?? []) : [];
  }
}

const transport = axios.create({
  adapter: 'fetch',
  responseType: 'text',
  transformRequest: [],
  transformResponse: [],
  validateStatus: () => true,
  withXSRFToken: false,
  timeout: 0,
});

function readBody(response: AxiosResponse<string>): unknown {
  const text = response.data;
  const contentType = response.headers['content-type'];
  const isJson = typeof contentType === 'string' && contentType.includes('application/json');
  if (!isJson || text === '') {
    return text;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function requestHeaders(init: HeadersInit | undefined): AxiosHeaders {
  const source = new Headers(init);
  if (!source.has('accept')) {
    source.set('accept', 'application/json');
  }
  const headers = new AxiosHeaders(Object.fromEntries(source.entries()));
  for (const name of ['content-type', 'user-agent']) {
    if (!source.has(name)) {
      headers.set(name, false);
    }
  }
  return headers;
}

function toFetchFailure(error: unknown, signal: AbortSignal | null | undefined): unknown {
  if (signal?.aborted === true) {
    return signal.reason;
  }
  if (!isAxiosError(error)) {
    return error;
  }
  return error.cause instanceof TypeError
    ? error.cause
    : new TypeError('Failed to fetch', { cause: error.cause });
}

export async function apiFetch<T>(
  path: ApiPath,
  parse: ResponseParser<T>,
  init: RequestInit = {},
): Promise<T> {
  const { method = 'GET', headers, body, signal, ...fetchOptions } = init;
  const config: AxiosRequestConfig = {
    url: `${API_BASE_PATH}${path}`,
    method,
    headers: requestHeaders(headers),
    fetchOptions,
  };
  if (body !== undefined && body !== null) {
    config.data = body;
  }
  if (signal !== undefined && signal !== null) {
    config.signal = signal;
  }

  let response: AxiosResponse<string>;
  try {
    response = await transport.request<string>(config);
  } catch (error) {
    throw toFetchFailure(error, signal);
  }

  const responseBody = readBody(response);

  if (response.status < 200 || response.status > 299) {
    throw new ApiError(response.status, responseBody, secondsOf(response.headers['retry-after']));
  }
  return parse(responseBody);
}

function contractParser<T>(path: ApiPath, schema: ResponseSchema<T>): ResponseParser<T> {
  return (body) => {
    try {
      return schema.parse(body);
    } catch (cause) {
      throw new ApiContractError(path, cause);
    }
  };
}

export function apiGet<T>(
  path: ApiPath,
  schema: ResponseSchema<T>,
  init: Omit<RequestInit, 'method' | 'body'> = {},
): Promise<T> {
  return apiFetch(path, contractParser(path, schema), { ...init, method: 'GET' });
}

export function apiSend<T>(
  method: ApiSendMethod,
  path: ApiPath,
  body: unknown,
  schema: ResponseSchema<T>,
): Promise<T> {
  const headers = new Headers();
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
    init.body = JSON.stringify(body);
  }
  return apiFetch(path, contractParser(path, schema), init);
}
