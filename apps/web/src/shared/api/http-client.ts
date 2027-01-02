import { ApiContractError } from './api-error';
import type { ApiPath } from './api-path';
import { getCsrfToken } from './csrf-token';
import { sendRequest } from './transport';

export type ResponseSchema<T> = Readonly<{
  parse: (body: unknown) => T;
}>;

type ReadOptions = Readonly<{
  signal?: AbortSignal;
}>;

export const httpClient = {
  async get<T>(path: ApiPath, schema: ResponseSchema<T>, { signal }: ReadOptions = {}): Promise<T> {
    const body = await sendRequest({ method: 'GET', path, signal });
    return checkContract(path, body, schema);
  },

  post<T>(path: ApiPath, body: unknown, schema: ResponseSchema<T>): Promise<T> {
    return sendChange('POST', path, body, schema);
  },

  patch<T>(path: ApiPath, body: unknown, schema: ResponseSchema<T>): Promise<T> {
    return sendChange('PATCH', path, body, schema);
  },
};

async function sendChange<T>(
  method: 'PATCH' | 'POST',
  path: ApiPath,
  body: unknown,
  schema: ResponseSchema<T>,
): Promise<T> {
  const csrfToken = await getCsrfToken(path);
  const responseBody = await sendRequest({ method, path, body, csrfToken });
  return checkContract(path, responseBody, schema);
}

function checkContract<T>(path: ApiPath, body: unknown, schema: ResponseSchema<T>): T {
  try {
    return schema.parse(body);
  } catch (cause) {
    throw new ApiContractError(path, cause);
  }
}
