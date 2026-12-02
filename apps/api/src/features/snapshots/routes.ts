import { SessionParams } from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { SnapshotsService } from './service';

export const snapshotsRoutes: FastifyPluginCallback<{ snapshots: SnapshotsService }> = (
  app,
  { snapshots },
  done,
) => {
  app.get('/sessions/:id/snapshot', async (request) => {
    const { id } = parseInput(SessionParams, request.params, 'params');
    return snapshots.read(principalOf(request), id);
  });

  done();
};
