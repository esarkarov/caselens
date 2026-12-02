import { CaseParams, CaseSessionResponse } from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { SessionsService } from './service';

export const sessionsRoutes: FastifyPluginCallback<{ sessions: SessionsService }> = (
  app,
  { sessions },
  done,
) => {
  app.post('/cases/:caseId/session', async (request) => {
    const { caseId } = parseInput(CaseParams, request.params, 'params');
    const session = await sessions.openForCase(principalOf(request), caseId);
    return CaseSessionResponse.parse({ session });
  });

  done();
};
