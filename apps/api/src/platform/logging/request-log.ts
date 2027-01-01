import {
  LogController,
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type onRequestAbortHookHandler,
  type onRequestHookHandler,
  type preValidationHookHandler,
} from 'fastify';

import { describeFailure } from './describe-failure';
import { createLogScope, type LogFields, type LogScope } from './log-fields';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** A probe: its successful requests are logged at `debug` only. */
    probe?: boolean;
  }
  interface FastifyRequest {
    logScope: (LogScope & { readonly reply: FastifyReply }) | null;
  }
}

/** The route's pattern; an unknown path is not repeated, because it can hold any text. */
export const routeOf = (request: Pick<FastifyRequest, 'method' | 'routeOptions'>): string =>
  `${request.method} ${request.routeOptions.url ?? '(no route)'}`;

/** The first hook: from here on every line written for the request carries its fields. */
export const openLogScope: onRequestHookHandler = (request, reply, done) => {
  const add = (added: LogFields) => {
    request.log = request.log.child(added);
    reply.log = request.log;
  };
  const route = routeOf(request);
  add({ route });
  const scope = createLogScope({ requestId: request.id, route }, add);
  request.logScope = { ...scope, reply };
  request.log.debug({ req: request }, 'incoming request');
  scope.run(done);
};

/** The body arrives through events of the socket, which do not carry the scope. */
export const resumeLogScope: preValidationHookHandler = (request, _reply, done) => {
  if (request.logScope) request.logScope.run(done);
  else done();
};

/** An open stream writes its own lines, one when it opens and one when it closes. */
const isEventStream = (reply: FastifyReply): boolean =>
  reply.raw.getHeader('content-type') === 'text/event-stream';

const durationOf = (reply: FastifyReply) => ({ durationMs: Math.round(reply.elapsedTime) });

/** A client that leaves before the answer gets no `request completed` line, so this ends it. */
export const logAbortedRequest: onRequestAbortHookHandler = (request, done) => {
  const reply = request.logScope?.reply;
  if (reply && !isEventStream(reply)) {
    request.log.info(durationOf(reply), 'request aborted by the client');
  }
  done();
};

/** Fastify's own lines, without the error messages and URLs it would put in some of them. */
export class RequestLogController extends LogController {
  constructor() {
    super({ requestIdLogLabel: 'requestId' });
  }

  /** Written by `openLogScope`, which knows the route. */
  override incomingRequest(): void {
    return undefined;
  }

  override requestCompleted(
    error: Error | null | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void {
    const fields = { status: reply.statusCode, ...durationOf(reply) };
    if (error) {
      reply.log.error({ ...fields, ...describeFailure(error) }, 'request errored');
      return;
    }
    if (isEventStream(reply)) return;
    const quiet = request.routeOptions.config.probe === true && reply.statusCode < 400;
    if (quiet) reply.log.debug(fields, 'request completed');
    else reply.log.info(fields, 'request completed');
  }

  override defaultErrorLog(error: Error, _request: FastifyRequest, reply: FastifyReply): void {
    reply.log.error(describeFailure(error), 'error handler failed');
  }

  override writeHeadError(error: Error, _request: FastifyRequest, reply: FastifyReply): void {
    reply.log.warn(describeFailure(error), 'response head could not be written');
  }

  override headersAlreadySent(_error: Error, _request: FastifyRequest, reply: FastifyReply): void {
    reply.log.warn('reply was already sent');
  }

  override routeNotFound(request: FastifyRequest): void {
    request.log.info('route not found');
  }

  override serviceUnavailable(logger: FastifyBaseLogger): void {
    logger.info({ component: 'shutdown', status: 503 }, 'request refused: the server is closing');
  }

  override serverListening(
    logger: FastifyBaseLogger,
    _server: FastifyInstance,
    address: string,
  ): void {
    logger.info({ component: 'startup', address }, 'server listening');
  }
}
