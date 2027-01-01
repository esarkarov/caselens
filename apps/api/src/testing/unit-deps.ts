import { randomUUID } from 'node:crypto';

import { createFakeRunner } from '@caselens/agent';
import type { Principal } from '@caselens/contracts';
import { createDatabase } from '@caselens/db';

import type { AppDeps } from '../app';
import type { EventFeed } from '../features/events';
import { createCsrfTokens, type AuthPort } from '../platform/auth';
import { loadConfig, type RateLimitSettings } from '../platform/config';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import { createAgentRuntime } from '../runtime';

export const UNREACHABLE_DATABASE_URL = 'postgres://nobody:nobody-password@127.0.0.1:1/none';
const UNIT_AUTH_SECRET = 'unit-test-auth-secret'.padEnd(32, '-');
const UNIT_APP_BASE_URL = 'http://127.0.0.1:3000';

/** The production defaults, read through the settings like any other start. */
export function defaultRateLimits(): RateLimitSettings {
  return loadConfig({
    DATABASE_URL: UNREACHABLE_DATABASE_URL,
    BETTER_AUTH_SECRET: UNIT_AUTH_SECRET,
    APP_BASE_URL: UNIT_APP_BASE_URL,
  }).rateLimits;
}

export const unitCsrfTokens = () =>
  createCsrfTokens({ secret: UNIT_AUTH_SECRET, appBaseUrl: UNIT_APP_BASE_URL });

const SESSION_LIFETIME_MS = 60 * 60 * 1000;

/** A port whose every request belongs to one session of `principal`, or to none. */
export function fakeAuthPort(
  principal: Principal | null = null,
  userName: string | null = null,
): AuthPort {
  const session = principal && {
    id: randomUUID(),
    expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
    principal,
    userName,
  };
  return {
    resolveSession: () => Promise.resolve(session),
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
  start: () => ({ ready: Promise.resolve(), downMs: () => 0, close: () => Promise.resolve() }),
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
      csrf: unitCsrfTokens(),
    },
    appBaseUrl: UNIT_APP_BASE_URL,
    eventFeed: silentEventFeed,
    shutdownTimeoutMs: 2_000,
    rateLimiter: createRateLimiter({ settings: defaultRateLimits() }),
    ...overrides,
  };
}
