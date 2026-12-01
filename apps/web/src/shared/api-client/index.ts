import { ErrorEnvelope, type ErrorCode, type ErrorIssue } from '@caselens/contracts';

export const API_BASE_PATH = '/api/v1';

export type ApiPath = `/${string}`;

export type ResponseParser<T> = (body: unknown) => T;

export interface ResponseSchema<T> {
  parse(input: unknown): T;
}

export type ApiSendMethod = 'POST';

export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly code: ErrorCode | null;
  readonly issues: readonly ErrorIssue[];

  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API request failed with status ${String(status)}`);
    const envelope = ErrorEnvelope.safeParse(body);
    this.code = envelope.success ? envelope.data.error.code : null;
    this.issues = envelope.success ? (envelope.data.error.issues ?? []) : [];
  }
}

export class ApiContractError extends Error {
  override readonly name = 'ApiContractError';

  constructor(
    readonly path: ApiPath,
    cause: unknown,
  ) {
    super(`Response from ${path} does not match its contract`, { cause });
  }
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  const isJson = response.headers.get('content-type')?.includes('application/json') ?? false;
  if (!isJson || text === '') {
    return text;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export async function apiFetch<T>(
  path: ApiPath,
  parse: ResponseParser<T>,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('accept')) {
    headers.set('accept', 'application/json');
  }

  const response = await fetch(`${API_BASE_PATH}${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
  });

  const body = await readBody(response);

  if (!response.ok) {
    throw new ApiError(response.status, body);
  }
  return parse(body);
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
  idempotencyKey?: string,
): Promise<T> {
  const headers = new Headers();
  if (idempotencyKey !== undefined) {
    headers.set('idempotency-key', idempotencyKey);
  }
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
    init.body = JSON.stringify(body);
  }
  return apiFetch(path, contractParser(path, schema), init);
}
