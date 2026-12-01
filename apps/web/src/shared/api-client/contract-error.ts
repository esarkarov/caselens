export type ApiPath = `/${string}`;

export class ApiContractError extends Error {
  override readonly name = 'ApiContractError';

  constructor(
    readonly path: ApiPath,
    cause: unknown,
  ) {
    super(`Response from ${path} does not match its contract`, { cause });
  }
}
