import {
  ListMembersResponse,
  MemberParams,
  MemberResponse,
  UpdateMemberRequest,
} from '@caselens/contracts';
import type { FastifyPluginCallback } from 'fastify';

import { principalOf } from '../../platform/auth';
import { parseInput } from '../../platform/http';
import type { MembersService } from './members';

export const membersRoutes: FastifyPluginCallback<{ members: MembersService }> = (
  app,
  { members },
  done,
) => {
  app.get('/members', async (request) =>
    ListMembersResponse.parse(await members.list(principalOf(request))),
  );

  app.patch('/members/:id', { config: { rateLimit: 'roleChanges' } }, async (request) => {
    const { id } = parseInput(MemberParams, request.params, 'params');
    const { role } = parseInput(UpdateMemberRequest, request.body, 'body');
    return MemberResponse.parse(
      await members.changeRole(principalOf(request), id, role, request.id),
    );
  });

  done();
};
