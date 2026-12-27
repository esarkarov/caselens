import {
  ActionRequest,
  ActionResponse,
  ApprovalDecisionRequest,
  ApprovalParams,
  Interaction,
  ListApprovalsQuery,
  ListApprovalsResponse,
  SessionActionsResponse,
  SessionParams,
} from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { ActionsService } from './service';

export interface ActionsRoutesOptions {
  actions: Pick<
    ActionsService,
    'requestAction' | 'declineProposal' | 'listSessionActions' | 'listApprovals' | 'decideApproval'
  >;
}

export const actionsRoutes: FastifyPluginCallback<ActionsRoutesOptions> = (
  app,
  { actions },
  done,
) => {
  app.post(
    '/sessions/:id/actions',
    { config: { rateLimit: 'actionRequests' } },
    async (request, reply) => {
      const { id } = parseInput(SessionParams, request.params, 'params');
      const body = parseInput(ActionRequest, request.body, 'body');
      const result = await actions.requestAction(principalOf(request), id, body, request.id);
      void reply.status(result.status);
      return ActionResponse.parse({ action: result.action });
    },
  );

  app.post(
    '/sessions/:id/actions/decline',
    { config: { rateLimit: 'actionRequests' } },
    async (request) => {
      const { id } = parseInput(SessionParams, request.params, 'params');
      const body = parseInput(Interaction, request.body, 'body');
      const { action } = await actions.declineProposal(principalOf(request), id, body, request.id);
      return ActionResponse.parse({ action });
    },
  );

  app.get('/sessions/:id/actions', async (request) => {
    const { id } = parseInput(SessionParams, request.params, 'params');
    return SessionActionsResponse.parse(await actions.listSessionActions(principalOf(request), id));
  });

  app.get('/approvals', async (request) => {
    const query = parseInput(ListApprovalsQuery, request.query, 'query');
    return ListApprovalsResponse.parse(await actions.listApprovals(principalOf(request), query));
  });

  app.post(
    '/approvals/:approvalId/decision',
    { config: { rateLimit: 'approvalDecisions' } },
    async (request, reply) => {
      const { approvalId } = parseInput(ApprovalParams, request.params, 'params');
      const body = parseInput(ApprovalDecisionRequest, request.body, 'body');
      const result = await actions.decideApproval(
        principalOf(request),
        approvalId,
        body,
        request.id,
      );
      void reply.status(result.status);
      return ActionResponse.parse({ action: result.action });
    },
  );

  done();
};
