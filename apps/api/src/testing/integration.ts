import { randomUUID } from 'node:crypto';

import { createFakeRunner, type AgentRunner } from '@caselens/agent';
import { ROLES, newId, type CaseStatus, type CaseType, type Role } from '@caselens/contracts';
import { cases, createDatabase, type DatabaseHandle } from '@caselens/db';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import type { Logger } from 'pino';

import { buildApp, type AppDeps } from '../app';
import { CSRF_HEADER, createAuth, type AuthModule } from '../platform/auth';
import {
  loadConfig,
  requireAdminUrl,
  type Config,
  type RateLimitSettings,
} from '../platform/config';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import { silentEventFeed } from './unit-deps';
import { createAgentRuntime, type AgentRuntime } from '../runtime';

export const TEST_DATABASE = 'caselens_test';
export const TEST_PASSWORD = 'integration-test-password';

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

export function integrationUrls() {
  const config = loadConfig();
  const serverAdminUrl = requireAdminUrl(config);
  return {
    config,
    serverAdminUrl,
    database: TEST_DATABASE,
    adminUrl: withDatabase(serverAdminUrl, TEST_DATABASE),
    appUrl: withDatabase(config.database.url, TEST_DATABASE),
  };
}

export interface Harness {
  readonly config: Config;
  readonly adminUrl: string;
  readonly appUrl: string;
  readonly database: DatabaseHandle;
  readonly auth: AuthModule;
  readonly app: FastifyInstance;
  readonly runtime: AgentRuntime;
  close(): Promise<void>;
}

/** A file's harness pool; `vitest.integration.config.ts` counts it in the connection budget. */
export const HARNESS_POOL_SIZE = 5;

export interface HarnessOptions extends Partial<Omit<AppDeps, 'logger'>> {
  readonly logger?: Logger;
  readonly runner?: AgentRunner;
  readonly maxConnections?: number;
  /** Over the harness's high numbers; a rate-limit test lowers the ones it is about. */
  readonly rateLimits?: Partial<RateLimitSettings>;
  readonly now?: () => number;
}

/** Far above what any suite sends, so only a rate-limit test meets a limit. */
const HARNESS_RATE_LIMIT = 100_000;

export function harnessRateLimits(lowered: Partial<RateLimitSettings> = {}): RateLimitSettings {
  const settings = loadConfig().rateLimits;
  for (const name of Object.keys(settings) as (keyof RateLimitSettings)[]) {
    settings[name] = lowered[name] ?? HARNESS_RATE_LIMIT;
  }
  return settings;
}

export async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
  const {
    runner = createFakeRunner(),
    maxConnections = HARNESS_POOL_SIZE,
    rateLimits,
    now,
    ...overrides
  } = options;
  const { config, adminUrl, appUrl } = integrationUrls();
  const database = createDatabase(appUrl, { maxConnections });
  const auth = createAuth({
    db: database.db,
    secret: config.auth.secret,
    appBaseUrl: config.auth.appBaseUrl,
  });
  const logger = overrides.logger ?? createLogger({ log: { level: 'silent' } });
  const runtime =
    overrides.runtime ??
    createAgentRuntime({
      db: database.db,
      logger,
      runner,
      members: auth.port,
      heartbeatIntervalMs: 200,
      staleAfterMs: 30_000,
    });
  const app = buildApp({
    database,
    auth,
    appBaseUrl: config.auth.appBaseUrl,
    eventFeed: silentEventFeed,
    shutdownTimeoutMs: 5_000,
    rateLimiter: createRateLimiter({
      settings: harnessRateLimits(rateLimits),
      ...(now ? { now } : {}),
    }),
    ...overrides,
    logger,
    runtime,
  });
  await app.ready();
  return {
    config,
    adminUrl,
    appUrl,
    database,
    auth,
    app,
    runtime,
    async close() {
      await app.close();
      await database.close();
    },
  };
}

export interface TenantUser {
  readonly id: string;
  readonly email: string;
}

export interface Tenant {
  readonly organizationId: string;
  readonly users: Readonly<Record<Role, TenantUser>>;
}

export async function createTenant(harness: Harness): Promise<Tenant> {
  const tag = randomUUID().slice(0, 8);
  const created = new Map<Role, TenantUser>();
  for (const role of ROLES) {
    const email = `${role}-${tag}@it.example`;
    const id = await harness.auth.admin.ensureUser({
      email,
      password: TEST_PASSWORD,
      name: `${role} ${tag}`,
    });
    created.set(role, { id, email });
  }
  const pick = (role: Role): TenantUser => {
    const user = created.get(role);
    if (!user) throw new Error(`missing ${role}`);
    return user;
  };
  const users = {
    tier1: pick('tier1'),
    tier2: pick('tier2'),
    manager: pick('manager'),
    admin: pick('admin'),
  };
  const organizationId = await harness.auth.admin.ensureOrganization({
    slug: `it-${tag}`,
    name: `Integration ${tag}`,
    creatorUserId: users.admin.id,
  });
  for (const role of ['tier1', 'tier2', 'manager'] as const) {
    await harness.auth.admin.ensureMember({ organizationId, userId: users[role].id, role });
  }
  return { organizationId, users };
}

export interface CaseOverrides {
  assigneeUserId?: string | null;
  status?: CaseStatus;
  type?: CaseType;
}

export async function insertCase(
  harness: Harness,
  organizationId: string,
  overrides: CaseOverrides = {},
): Promise<string> {
  const id = newId('case');
  await harness.database.db.insert(cases).values({
    id,
    organizationId,
    externalRef: `IT-${randomUUID().slice(0, 8)}`,
    type: overrides.type ?? 'late_delivery',
    status: overrides.status ?? 'open',
    assigneeUserId: overrides.assigneeUserId ?? null,
    orderRef: 'ORD-TEST',
    customerRef: 'CUS-TEST',
    subject: 'Synthetic integration case',
  });
  return id;
}

export async function signIn(harness: Harness, email: string): Promise<string> {
  const response = await harness.app.inject({
    method: 'POST',
    url: '/api/v1/auth/sign-in/email',
    headers: { origin: harness.config.auth.appBaseUrl, 'content-type': 'application/json' },
    payload: { email, password: TEST_PASSWORD },
  });
  if (response.statusCode !== 200) {
    throw new Error(`sign-in failed for ${email}: ${String(response.statusCode)} ${response.body}`);
  }
  const header = response.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : header === undefined ? [] : [header];
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
}

/** What a page sends with a mutation: its cookies, and the token it reads from them as the header. */
export function browserHeaders(
  harness: Pick<Harness, 'auth'>,
  cookie: string | undefined,
): Record<string, string> {
  if (!cookie) return {};
  const token = harness.auth.csrf.cookieOf(cookie);
  return { cookie, ...(token === null ? {} : { [CSRF_HEADER]: token }) };
}

export function get(
  harness: Harness,
  url: string,
  cookie?: string,
  extra: Omit<InjectOptions, 'method' | 'url'> = {},
): Promise<LightMyRequestResponse> {
  return harness.app.inject({
    method: 'GET',
    url,
    ...extra,
    headers: { ...(cookie ? { cookie } : {}), ...extra.headers },
  });
}
