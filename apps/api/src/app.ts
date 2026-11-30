import type { Database } from '@caselens/db';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';

import { casesRoutes, createCasesService } from './features/cases';
import { createDatasetsService, datasetsRoutes } from './features/datasets';
import { createPolicyService, policyRoutes } from './features/policy';
import { createSessionsService } from './features/sessions';
import { authRoutes, authenticate, type AuthModule } from './platform/auth';
import { registerErrorHandling } from './platform/errors';
import { API_PREFIX, healthRoutes, meRoutes } from './platform/http';
import { REQUEST_ID_HEADER, generateRequestId } from './platform/logging';

export interface AppDeps {
  logger: FastifyBaseLogger;
  database: { readonly db: Database; ping(): Promise<void> };
  auth: Pick<AuthModule, 'port' | 'handler'>;
  appBaseUrl: string;
}

export function buildApp({ logger, database, auth, appBaseUrl }: AppDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: generateRequestId,
    requestIdHeader: false,
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    return503OnClosing: true,
  });

  app.decorateRequest('principal', null);
  app.addHook('onRequest', (request, reply, done) => {
    void reply.header(REQUEST_ID_HEADER, request.id);
    done();
  });

  const cases = createCasesService(database.db);
  const sessions = createSessionsService(database.db, { cases });
  const datasets = createDatasetsService(database.db, { sessions, cases });
  const policy = createPolicyService(database.db);

  registerErrorHandling(app);
  void app.register(healthRoutes, {
    prefix: API_PREFIX,
    checkDatabase: () => database.ping(),
  });
  void app.register(authRoutes, { auth, appBaseUrl });
  void app.register(
    (scope, _options, done) => {
      scope.addHook('preHandler', authenticate(auth.port));
      void scope.register(meRoutes, { auth: auth.port });
      void scope.register(casesRoutes, { cases });
      void scope.register(policyRoutes, { policy });
      void scope.register(datasetsRoutes, { datasets });
      done();
    },
    { prefix: API_PREFIX },
  );

  return app;
}
