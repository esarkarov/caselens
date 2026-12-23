import { UsageQuery, UsageResponse } from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { UsageService } from './service';

export const usageRoutes: FastifyPluginCallback<{ usage: UsageService }> = (
  app,
  { usage },
  done,
) => {
  app.get('/usage', { config: { rateLimit: 'reads' } }, async (request) => {
    const query = parseInput(UsageQuery, request.query, 'query');
    return UsageResponse.parse(await usage.read(principalOf(request), query));
  });

  done();
};
