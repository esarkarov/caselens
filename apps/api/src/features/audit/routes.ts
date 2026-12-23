import { ListAuditQuery, ListAuditResponse, PageQuery, SessionParams } from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { AuditReader } from './reader';

export const auditRoutes: FastifyPluginCallback<{ auditReader: AuditReader }> = (
  app,
  { auditReader },
  done,
) => {
  app.get('/sessions/:id/audit', { config: { rateLimit: 'reads' } }, async (request) => {
    const { id } = parseInput(SessionParams, request.params, 'params');
    const query = parseInput(PageQuery, request.query, 'query');
    return ListAuditResponse.parse(
      await auditReader.listForSession(principalOf(request), id, query),
    );
  });

  app.get('/audit', { config: { rateLimit: 'reads' } }, async (request) => {
    const query = parseInput(ListAuditQuery, request.query, 'query');
    return ListAuditResponse.parse(
      await auditReader.listForOrganization(principalOf(request), query),
    );
  });

  done();
};
