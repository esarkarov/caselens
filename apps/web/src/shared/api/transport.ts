import axios, { isAxiosError, type AxiosRequestConfig, type AxiosResponse } from 'axios';

import { ApiError } from './api-error';
import { API_BASE_PATH, type ApiPath } from './api-path';

type ReadRequest = Readonly<{
  method: 'GET';
  path: ApiPath;
  signal?: AbortSignal | undefined;
}>;

type ChangeRequest = Readonly<{
  method: 'PATCH' | 'POST';
  path: ApiPath;
  body: unknown;
  csrfToken: string | null;
}>;

type ApiRequest = ReadRequest | ChangeRequest;

const transport = axios.create({
  adapter: 'fetch',
  fetchOptions: { redirect: 'error' },
  responseType: 'text',
  transformRequest: [],
  transformResponse: [],
  validateStatus: () => true,
  withXSRFToken: false,
  timeout: 0,
});

export async function sendRequest(request: ApiRequest): Promise<unknown> {
  const response = await receiveResponse(request);
  const body = readBody(response);

  if (response.status < 200 || response.status > 299) {
    throw new ApiError(response.status, body, readRetryAfterSeconds(response));
  }
  return body;
}

async function receiveResponse(request: ApiRequest): Promise<AxiosResponse<string>> {
  const config = request.method === 'GET' ? createReadConfig(request) : createChangeConfig(request);
  try {
    return await transport.request<string>(config);
  } catch (error) {
    if (request.method === 'GET' && request.signal?.aborted === true) throw request.signal.reason;
    throw convertToFetchError(error);
  }
}

function createReadConfig({ method, path, signal }: ReadRequest): AxiosRequestConfig {
  return {
    method,
    url: `${API_BASE_PATH}${path}`,
    headers: createHeaders(),
    ...(signal === undefined ? {} : { signal }),
  };
}

function createChangeConfig({ method, path, body, csrfToken }: ChangeRequest): AxiosRequestConfig {
  const headers = {
    ...createHeaders(),
    ...(csrfToken === null ? {} : { 'x-csrf-token': csrfToken }),
  };
  const config = { method, url: `${API_BASE_PATH}${path}`, headers };
  if (body === undefined) return config;

  return {
    ...config,
    headers: { ...headers, 'content-type': 'application/json' },
    data: JSON.stringify(body),
  };
}

function createHeaders() {
  return { accept: 'application/json', 'content-type': false, 'user-agent': false };
}

function convertToFetchError(error: unknown): unknown {
  if (!isAxiosError(error)) return error;
  if (error.cause instanceof TypeError) return error.cause;
  return new TypeError('Failed to fetch', { cause: error.cause });
}

function readBody(response: AxiosResponse<string>): unknown {
  const text = response.data;
  const contentType: unknown = response.headers['content-type'];
  const isJson = typeof contentType === 'string' && contentType.includes('application/json');
  if (!isJson) return text;

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function readRetryAfterSeconds(response: AxiosResponse<string>): number | null {
  const header: unknown = response.headers['retry-after'];
  if (typeof header !== 'string' || !/^\d{1,7}$/.test(header)) return null;
  return Number(header);
}
