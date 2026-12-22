import { MeResponse, type Principal } from '@caselens/contracts';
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

const AUTH_ENDPOINTS = ['/sign-in/email', '/sign-out'] as const;

export const authRoutes: FastifyPluginCallback<AuthRoutesOptions> = (app, options, done) => {
  for (const endpoint of AUTH_ENDPOINTS) {
    const path = `${AUTH_BASE_PATH}${endpoint}`;
    app.post(path, async (request, reply) => {
      const response = await options.auth.handler(
        new Request(new URL(path, options.appBaseUrl), {
          method: 'POST',
          headers: fromNodeHeaders(request.headers),
          ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        }),
      );
      void reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key !== 'set-cookie') void reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) void reply.header('set-cookie', cookies);
      return reply.send(response.body ? await response.text() : null);
    });
  }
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

export interface MeRoutesOptions {
  auth: AuthPort;
}

export const meRoutes: FastifyPluginCallback<MeRoutesOptions> = (app, options, done) => {
  app.get('/me', async (request) => {
    const principal = principalOf(request);
    const organization = await options.auth.getOrganization(principal.organizationId);
    if (!organization) throw unauthenticated();
    return MeResponse.parse({ principal, organization });
  });
  done();
};
