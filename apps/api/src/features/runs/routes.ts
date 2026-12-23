import {
  Interaction,
  RunParams,
  RunResponse,
  SessionParams,
  StartRunRequest,
  StartRunResponse,
} from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import { RUN_START_HOURLY_LIMITS, type RateLimiter } from '../../platform/rate-limit';
import type { SessionsService } from '../sessions';
import type { RunsService } from './service';

export interface RunsRoutesOptions {
  runs: Pick<RunsService, 'startRun' | 'startInteraction' | 'cancelRun' | 'retryRun'>;
  sessions: Pick<SessionsService, 'getVisibleSession'>;
  limiter: Pick<RateLimiter, 'giveBack'>;
}

export const runsRoutes: FastifyPluginCallback<RunsRoutesOptions> = (
  app,
  { runs, sessions, limiter },
  done,
) => {
  app.post(
    '/sessions/:id/messages',
    { config: { rateLimit: 'runStarts' } },
    async (request, reply) => {
      const { id } = parseInput(SessionParams, request.params, 'params');
      const body = parseInput(StartRunRequest, request.body, 'body');
      const principal = principalOf(request);
      await sessions.getVisibleSession(principal, id);
      const handle = await runs.startRun(principal, {
        sessionId: id,
        content: body.content,
        clientMsgId: body.clientMsgId,
        requestId: request.id,
      });
      void reply.status(handle.duplicate ? 200 : 202);
      return StartRunResponse.parse({
        run: handle.run,
        messageId: handle.messageId,
        duplicate: handle.duplicate,
      });
    },
  );

  app.post(
    '/sessions/:id/interactions',
    { config: { rateLimit: 'interactions' } },
    async (request, reply) => {
      const { id } = parseInput(SessionParams, request.params, 'params');
      const body = parseInput(Interaction, request.body, 'body');
      const principal = principalOf(request);
      await sessions.getVisibleSession(principal, id);
      const handle = await runs.startInteraction(principal, {
        sessionId: id,
        interaction: body,
        requestId: request.id,
      });
      if (handle.duplicate && request.rateLimitReceipt) {
        await limiter.giveBack(request.rateLimitReceipt, RUN_START_HOURLY_LIMITS);
      }
      void reply.status(handle.duplicate ? 200 : 202);
      return StartRunResponse.parse({
        run: handle.run,
        messageId: handle.messageId,
        duplicate: handle.duplicate,
      });
    },
  );

  const cancelExempt = {
    exempt:
      'acts only on an active or interrupted run, whose start is limited; a repeat writes nothing',
  };

  app.post('/runs/:id/cancel', { config: { rateLimit: cancelExempt } }, async (request) => {
    const { id } = parseInput(RunParams, request.params, 'params');
    return RunResponse.parse({
      run: await runs.cancelRun(principalOf(request), id, request.id),
    });
  });

  app.post('/runs/:id/retry', { config: { rateLimit: 'runStarts' } }, async (request, reply) => {
    const { id } = parseInput(RunParams, request.params, 'params');
    const handle = await runs.retryRun(principalOf(request), id, request.id);
    void reply.status(202);
    return RunResponse.parse({ run: handle.run });
  });

  done();
};
