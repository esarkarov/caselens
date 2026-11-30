import type { Principal } from '@caselens/contracts';
import { createDatabase } from '@caselens/db';

import type { AppDeps } from '../app';
import type { AuthPort } from '../platform/auth';
import { createLogger } from '../platform/logging';

export const UNREACHABLE_DATABASE_URL = 'postgres://nobody:nobody-password@127.0.0.1:1/none';

export function fakeAuthPort(principal: Principal | null = null): AuthPort {
  return {
    resolvePrincipal: () => Promise.resolve(principal),
    getOrganization: (organizationId) =>
      Promise.resolve({ id: organizationId, name: 'Test Org', slug: 'test-org' }),
  };
}

export function unitTestDeps(overrides: Partial<AppDeps> = {}): AppDeps {
  const database = createDatabase(UNREACHABLE_DATABASE_URL, { connectionTimeoutMs: 500 });
  return {
    logger: createLogger({ log: { level: 'silent' } }),
    database,
    auth: {
      port: fakeAuthPort(),
      handler: () => Promise.resolve(new Response(null, { status: 404 })),
    },
    appBaseUrl: 'http://127.0.0.1:3000',
    ...overrides,
  };
}
