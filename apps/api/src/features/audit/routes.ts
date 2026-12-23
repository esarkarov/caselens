import { ListAuditQuery, ListAuditResponse, PageQuery, SessionParams } from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import { logSensitiveRead } from '../../platform/logging';
import type { AuditReader } from './reader';

export const auditRoutes: FastifyPluginCallback<{ auditReader: AuditReader }> = (
  app,
  { auditReader },
  done,
) => {
  app.get('/sessions/:id/audit', { config: { rateLimit: 'reads' } }, async (request) => {
    const { id } = parseInput(SessionParams, request.params, 'params');
    const query = parseInput(PageQuery, request.query, 'query');
    const principal = principalOf(request);
    const page = ListAuditResponse.parse(await auditReader.listForSession(principal, id, query));
    logSensitiveRead(request, principal);
    return page;
  });

  app.get('/audit', { config: { rateLimit: 'reads' } }, async (request) => {
    const query = parseInput(ListAuditQuery, request.query, 'query');
    const principal = principalOf(request);
    const page = ListAuditResponse.parse(await auditReader.listForOrganization(principal, query));
    logSensitiveRead(request, principal);
    return page;
  });

  done();
};
