import { createFakeRunner } from '@caselens/agent';
import type { Principal } from '@caselens/contracts';
import { createDatabase } from '@caselens/db';

import type { AppDeps } from '../app';
import type { EventFeed } from '../features/events';
import type { AuthPort } from '../platform/auth';
import { createLogger } from '../platform/logging';
import { createAgentRuntime } from '../runtime';

export const UNREACHABLE_DATABASE_URL = 'postgres://nobody:nobody-password@127.0.0.1:1/none';

export function fakeAuthPort(principal: Principal | null = null): AuthPort {
  return {
    resolvePrincipal: () => Promise.resolve(principal),
    getOrganization: (organizationId) =>
      Promise.resolve({ id: organizationId, name: 'Test Org', slug: 'test-org' }),
    findMember: (organizationId, userId) =>
      Promise.resolve(
        principal?.organizationId === organizationId && principal.userId === userId
          ? { userId, name: 'Test User', role: principal.role }
          : null,
      ),
    listMembers: () => Promise.resolve([]),
    lockMembersForRoleChange: () => Promise.resolve([]),
    setMemberRole: () => Promise.reject(new Error('The unit test port writes no member')),
  };
}

export const silentEventFeed: EventFeed = {
  start: () => ({ ready: Promise.resolve(), close: () => Promise.resolve() }),
};

export function unitTestDeps(overrides: Partial<AppDeps> = {}): AppDeps {
  const database = createDatabase(UNREACHABLE_DATABASE_URL, { connectionTimeoutMs: 500 });
  const logger = createLogger({ log: { level: 'silent' } });
  return {
    logger,
    runtime: createAgentRuntime({
      db: database.db,
      logger,
      runner: createFakeRunner(),
      members: fakeAuthPort(),
      heartbeatIntervalMs: 60_000,
      staleAfterMs: 120_000,
    }),
    database,
    auth: {
      port: fakeAuthPort(),
      handler: () => Promise.resolve(new Response(null, { status: 404 })),
    },
    appBaseUrl: 'http://127.0.0.1:3000',
    eventFeed: silentEventFeed,
    shutdownTimeoutMs: 2_000,
    ...overrides,
  };
}
