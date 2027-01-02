import {
  ErrorEnvelope,
  type ErrorCode,
  type ErrorIssue,
  type ErrorReason,
} from '@caselens/contracts';

import type { ApiPath } from './api-path';

export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly code: ErrorCode | null;
  readonly issues: readonly ErrorIssue[];
  readonly reason: ErrorReason | null;

  constructor(
    readonly status: number,
    readonly body: unknown,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`API request failed with status ${String(status)}`);
    const envelope = ErrorEnvelope.safeParse(body).data?.error;
    this.code = envelope?.code ?? null;
    this.issues = envelope?.issues ?? [];
    this.reason = envelope?.reason ?? null;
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
