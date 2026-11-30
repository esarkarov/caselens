import { DatasetParams, DatasetRowsPage, DatasetRowsQuery } from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { DatasetsService } from './service';

export const datasetsRoutes: FastifyPluginCallback<{ datasets: DatasetsService }> = (
  app,
  { datasets },
  done,
) => {
  app.get('/sessions/:id/datasets/:dsId', async (request) => {
    const params = parseInput(DatasetParams, request.params, 'params');
    const query = parseInput(DatasetRowsQuery, request.query, 'query');
    return DatasetRowsPage.parse(
      await datasets.getRowsPage(principalOf(request), params.id, params.dsId, query),
    );
  });

  done();
};
