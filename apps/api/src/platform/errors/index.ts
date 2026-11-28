import type { FastifyError, FastifyInstance } from 'fastify';

export interface ErrorIssue {
  path: string;
  message: string;
}

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    requestId: string;
    issues?: ErrorIssue[];
  };
}

const CODES_BY_STATUS: Readonly<Partial<Record<number, string>>> = {
  400: 'bad_request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  429: 'rate_limited',
};

function statusOf(error: FastifyError): number {
  const status = error.statusCode;
  return status !== undefined && status >= 400 && status < 600 ? status : 500;
}

export function envelope(
  code: string,
  message: string,
  requestId: string,
  issues?: ErrorIssue[],
): ErrorEnvelope {
  return { error: { code, message, requestId, ...(issues ? { issues } : {}) } };
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    const status = statusOf(error);
    if (status >= 500) {
      request.log.error({ err: error }, 'request failed');
      return reply.status(status).send(envelope('internal', 'Internal server error', request.id));
    }
    request.log.info({ err: error }, 'request rejected');
    if (error.validation) {
      const issues = error.validation.map((issue) => ({
        path: issue.instancePath,
        message: issue.message ?? 'invalid',
      }));
      return reply
        .status(status)
        .send(envelope('validation_failed', error.message, request.id, issues));
    }
    const code = CODES_BY_STATUS[status] ?? 'client_error';
    return reply.status(status).send(envelope(code, error.message, request.id));
  });

  app.setNotFoundHandler((request, reply) =>
    reply
      .status(404)
      .send(envelope('not_found', `Route ${request.method} ${request.url} not found`, request.id)),
  );
}
