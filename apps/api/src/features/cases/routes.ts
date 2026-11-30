import { Case, CaseParams, ListCasesQuery, ListCasesResponse } from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { CasesService } from './service';

export const casesRoutes: FastifyPluginCallback<{ cases: CasesService }> = (
  app,
  { cases },
  done,
) => {
  app.get('/cases', async (request) => {
    const query = parseInput(ListCasesQuery, request.query, 'query');
    return ListCasesResponse.parse(await cases.list(principalOf(request), query));
  });

  app.get('/cases/:caseId', async (request) => {
    const { caseId } = parseInput(CaseParams, request.params, 'params');
    return Case.parse(await cases.getVisible(principalOf(request), caseId));
  });

  done();
};
