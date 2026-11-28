// Spike C: Better Auth mounted in Fastify behind a proposed AuthPort (not product code).
import Fastify from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';

import { PRODUCT_ROLES, createAuth, type ProductRole } from './auth';
import { createDb } from './db';

export interface Principal {
  userId: string;
  organizationId: string;
  role: ProductRole;
}

export interface AuthPort {
  resolvePrincipal(headers: Headers): Promise<Principal | null>;
}

const isProductRole = (value: string): value is ProductRole =>
  (PRODUCT_ROLES as readonly string[]).includes(value);

const { db, authSchema } = createDb(
  'postgres://caselens:caselens_local_dev_only@127.0.0.1:55432/spike_c',
);
export const auth = createAuth(db, authSchema);

const authPort: AuthPort = {
  async resolvePrincipal(headers) {
    const session = await auth.api.getSession({ headers });
    const organizationId = session?.session.activeOrganizationId;
    if (!session || !organizationId) return null;
    const member = await auth.api.getActiveMember({ headers });
    const memberRoles = (member?.role ?? '')
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
    const [role] = memberRoles;
    if (memberRoles.length !== 1 || role === undefined || !isProductRole(role)) return null;
    return { userId: session.user.id, organizationId, role };
  },
};

const app = Fastify();

app.route({
  method: ['GET', 'POST'],
  url: '/api/v1/auth/*',
  async handler(request, reply) {
    const url = new URL(request.url, `http://${request.headers.host ?? '127.0.0.1'}`);
    const headers = fromNodeHeaders(request.headers);
    const req = new Request(url.toString(), {
      method: request.method,
      headers,
      ...(request.body ? { body: JSON.stringify(request.body) } : {}),
    });
    const response = await auth.handler(req);
    reply.status(response.status);
    response.headers.forEach((value, key) => {
      if (key !== 'set-cookie') reply.header(key, value);
    });
    const cookies = response.headers.getSetCookie();
    if (cookies.length > 0) reply.header('set-cookie', cookies);
    return reply.send(response.body ? await response.text() : null);
  },
});

app.get('/api/v1/me', async (request, reply) => {
  const principal = await authPort.resolvePrincipal(fromNodeHeaders(request.headers));
  if (!principal) return reply.status(401).send({ error: { code: 'UNAUTHENTICATED' } });
  return principal;
});

app.post<{ Body: { userId: string; role: string } }>(
  '/api/v1/spike/add-member',
  async (request) => {
    return auth.api.addMember({
      body: { userId: request.body.userId, role: request.body.role as ProductRole },
      headers: fromNodeHeaders(request.headers),
    });
  },
);

await app.listen({ host: '127.0.0.1', port: 4000 });
process.stdout.write('spike C API on :4000\n');
