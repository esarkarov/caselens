import type { Member, Principal } from '@caselens/contracts';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { registerErrorHandling } from '../../platform/errors';
import type { MembersService } from './members';
import { membersRoutes } from './routes';

const principal: Principal = {
  userId: globalThis.crypto.randomUUID(),
  organizationId: globalThis.crypto.randomUUID(),
  role: 'admin',
};

const member: Member = {
  id: globalThis.crypto.randomUUID(),
  userId: globalThis.crypto.randomUUID(),
  name: 'Avery Tier1',
  email: 'avery@example.com',
  role: 'tier1',
};

const leaky = { ...member, passwordHash: 'leaked-secret-value' };

describe('membersRoutes', () => {
  let app: FastifyInstance | undefined;
  let asked = 0;

  const serve = async (service: MembersService) => {
    app = Fastify();
    registerErrorHandling(app);
    app.decorateRequest('principal', null);
    app.addHook('onRequest', (request, _reply, done) => {
      request.principal = principal;
      done();
    });
    await app.register(membersRoutes, { members: service });
    await app.ready();
    return app;
  };

  const service = (answer: Member): MembersService => ({
    list: () => {
      asked += 1;
      return Promise.resolve({ members: [answer] });
    },
    changeRole: () => {
      asked += 1;
      return Promise.resolve({ member: answer });
    },
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    asked = 0;
  });

  it('answers the list and the change in the shape of the contract', async () => {
    const server = await serve(service(member));

    const listed = await server.inject({ url: '/members' });
    const changed = await server.inject({
      method: 'PATCH',
      url: `/members/${member.id}`,
      payload: { role: 'tier1' },
    });

    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({ members: [member] });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toEqual({ member });
  });

  it('sends nothing the contract does not hold, even when the service returns more', async () => {
    const server = await serve(service(leaky));

    const listed = await server.inject({ url: '/members' });
    const changed = await server.inject({
      method: 'PATCH',
      url: `/members/${member.id}`,
      payload: { role: 'tier2' },
    });

    expect(listed.statusCode).toBe(500);
    expect(listed.body).not.toContain('leaked-secret-value');
    expect(changed.statusCode).toBe(500);
    expect(changed.body).not.toContain('leaked-secret-value');
  });

  it.each([{ role: 'owner' }, {}, { role: 'tier2', email: 'new@example.com' }])(
    'refuses the body %j before the service is asked',
    async (payload) => {
      const server = await serve(service(member));

      const response = await server.inject({
        method: 'PATCH',
        url: `/members/${member.id}`,
        payload,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
      expect(asked).toBe(0);
    },
  );
});
