import type { ErrorCode, ErrorEnvelope, ErrorIssue, ErrorReason } from '@caselens/contracts';
import type { FastifyError, FastifyInstance } from 'fastify';

import { describeFailure } from '../logging';

export class AppError extends Error {
  override readonly name = 'AppError';

  constructor(
    readonly code: ErrorCode,
    readonly statusCode: number,
    message: string,
    readonly issues?: ErrorIssue[],
    readonly reason?: ErrorReason,
  ) {
    super(message);
  }
}

/** A rate-limit refusal. The limiter logs it at a bounded rate, so the error handler does not. */
export class RateLimitedError extends AppError {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
    reason?: ErrorReason,
  ) {
    super('too_many_requests', 429, message, undefined, reason);
  }
}

/** A refused CSRF token. The check logs it at a bounded rate, so the error handler does not. */
export class RequestNotVerifiedError extends AppError {
  constructor() {
    super('forbidden', 403, 'The request could not be verified. Reload the page and try again.');
  }
}

export const requestNotVerified = () => new RequestNotVerifiedError();
export const unauthenticated = () =>
  new AppError('unauthenticated', 401, 'Authentication required');
export const forbidden = (message = 'Not allowed for your role') =>
  new AppError('forbidden', 403, message);
export const actionDenied = (reason: string) =>
  new AppError('action_denied', 403, `The action was denied: ${reason}`);
export const notFound = (what: string) => new AppError('not_found', 404, `${what} not found`);
export const conflict = (message: string) => new AppError('conflict', 409, message);
export const validationFailed = (message: string, issues: ErrorIssue[]) =>
  new AppError('validation_failed', 400, message, issues);
export const serviceUnavailable = (message: string, reason?: ErrorReason) =>
  new AppError('service_unavailable', 503, message, undefined, reason);

const CODES_BY_STATUS: Readonly<Partial<Record<number, ErrorCode>>> = {
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  503: 'service_unavailable',
};

function statusOf(error: { statusCode?: number | undefined }): number {
  const status = error.statusCode;
  return status !== undefined && status >= 400 && status < 600 ? status : 500;
}

export function envelope(
  code: ErrorCode,
  message: string,
  requestId: string,
  issues?: ErrorIssue[],
  reason?: ErrorReason,
): ErrorEnvelope {
  return {
    error: {
      code,
      message,
      requestId,
      ...(issues ? { issues } : {}),
      ...(reason === undefined ? {} : { reason }),
    },
  };
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler<FastifyError | AppError>((error, request, reply) => {
    const status = statusOf(error);
    if (error instanceof RateLimitedError) {
      return reply
        .status(status)
        .header('retry-after', String(error.retryAfterSeconds))
        .send(envelope(error.code, error.message, request.id, undefined, error.reason));
    }
    if (error instanceof RequestNotVerifiedError) {
      return reply.status(status).send(envelope(error.code, error.message, request.id));
    }
    if (error instanceof AppError && status < 500) {
      request.log.info({ code: error.code }, 'request rejected');
      return reply
        .status(status)
        .send(envelope(error.code, error.message, request.id, error.issues));
    }
    if (status >= 500) {
      request.log.error(describeFailure(error), 'request failed');
      if (error instanceof AppError) {
        return reply
          .status(status)
          .send(envelope(error.code, error.message, request.id, undefined, error.reason));
      }
      return reply
        .status(status)
        .send(envelope('internal_error', 'Internal server error', request.id));
    }
    request.log.info(describeFailure(error), 'request rejected');
    if (!(error instanceof AppError) && error.validation) {
      const issues = error.validation.map((issue) => ({
        path: issue.instancePath,
        message: issue.message ?? 'invalid',
      }));
      return reply
        .status(status)
        .send(envelope('validation_failed', error.message, request.id, issues));
    }
    const code = CODES_BY_STATUS[status] ?? 'bad_request';
    return reply.status(status).send(envelope(code, error.message, request.id));
  });

  app.setNotFoundHandler((request, reply) =>
    reply
      .status(404)
      .send(envelope('not_found', `Route ${request.method} ${request.url} not found`, request.id)),
  );
}
