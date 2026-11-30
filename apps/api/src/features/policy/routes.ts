import {
  ListPoliciesResponse,
  PolicyVersionDetail,
  PolicyVersionParams,
} from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { PolicyService } from './service';

export const policyRoutes: FastifyPluginCallback<{ policy: PolicyService }> = (
  app,
  { policy },
  done,
) => {
  app.get('/policies', async (request) =>
    ListPoliciesResponse.parse(await policy.list(principalOf(request))),
  );

  app.get('/policies/:versionId', async (request) => {
    const { versionId } = parseInput(PolicyVersionParams, request.params, 'params');
    return PolicyVersionDetail.parse(await policy.get(principalOf(request), versionId));
  });

  done();
};
