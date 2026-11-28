import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';

import { registerErrorHandling } from './platform/errors';
import { API_PREFIX, healthRoutes } from './platform/http';
import { REQUEST_ID_HEADER, generateRequestId } from './platform/logging';

export interface AppDeps {
  logger: FastifyBaseLogger;
}

export function buildApp({ logger }: AppDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: generateRequestId,
    requestIdHeader: false,
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    return503OnClosing: true,
  });

  app.addHook('onRequest', (request, reply, done) => {
    void reply.header(REQUEST_ID_HEADER, request.id);
    done();
  });

  registerErrorHandling(app);
  void app.register(healthRoutes, { prefix: API_PREFIX });

  return app;
}
