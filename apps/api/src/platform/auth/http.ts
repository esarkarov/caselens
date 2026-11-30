import type { Principal } from '@caselens/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyPluginCallback, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';

import { unauthenticated } from '../errors';
import { AUTH_BASE_PATH, type AuthModule, type AuthPort } from './better-auth';

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal | null;
  }
}

export interface AuthRoutesOptions {
  auth: Pick<AuthModule, 'handler'>;
  appBaseUrl: string;
}

export const authRoutes: FastifyPluginCallback<AuthRoutesOptions> = (app, options, done) => {
  app.route({
    method: ['GET', 'POST'],
    url: `${AUTH_BASE_PATH}/*`,
    async handler(request, reply) {
      const hasBody = request.method !== 'GET' && request.body !== undefined;
      const response = await options.auth.handler(
        new Request(new URL(request.url, options.appBaseUrl), {
          method: request.method,
          headers: fromNodeHeaders(request.headers),
          ...(hasBody ? { body: JSON.stringify(request.body) } : {}),
        }),
      );
      void reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key !== 'set-cookie') void reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) void reply.header('set-cookie', cookies);
      return reply.send(response.body ? await response.text() : null);
    },
  });
  done();
};

export function authenticate(port: AuthPort): preHandlerAsyncHookHandler {
  return async (request, reply) => {
    const principal = await port.resolvePrincipal(request);
    if (!principal) throw unauthenticated();
    request.principal = principal;
    request.log = request.log.child({ organizationId: principal.organizationId });
    reply.log = request.log;
  };
}

export function principalOf(request: FastifyRequest): Principal {
  if (!request.principal) throw unauthenticated();
  return request.principal;
}
