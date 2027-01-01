import type { IncomingHttpHeaders } from 'node:http';

import { Role, type Organization, type Principal } from '@caselens/contracts';
import {
  and,
  asc,
  authSchema,
  eq,
  member,
  organization,
  sql,
  user,
  type Database,
  type Executor,
} from '@caselens/db';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { fromNodeHeaders } from 'better-auth/node';
import { organization as organizationPlugin } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements } from 'better-auth/plugins/organization/access';
import type { Logger } from 'pino';

import { describeFailure, type LogFields } from '../logging';
import { assertMemberName } from '../member-name';
import { createCsrfTokens, type CsrfTokens, type TokenSession } from './csrf';

export const AUTH_BASE_PATH = '/api/v1/auth';

export interface OrganizationMember {
  readonly userId: string;
  readonly name: string;
  readonly role: Role;
}

/** A member row as stored, its name not yet cut for a response. */
export interface StoredMember {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly role: Role;
}

/**
 * A live session: its id and end, the person's name as stored, and its principal when it has one
 * organization and a role.
 */
export interface AuthSession extends TokenSession {
  readonly principal: Principal | null;
  readonly userName: string | null;
}

export interface AuthPort {
  resolveSession(request: { headers: IncomingHttpHeaders }): Promise<AuthSession | null>;
  resolvePrincipal(request: { headers: IncomingHttpHeaders }): Promise<Principal | null>;
  getOrganization(organizationId: string): Promise<Organization | null>;
  /** The member's current name and role; `null` when absent or holding no product role. */
  findMember(organizationId: string, userId: string): Promise<OrganizationMember | null>;
  /** Members holding a product role, by name; at most `limit` of them. */
  listMembers(organizationId: string, limit: number): Promise<StoredMember[]>;
  /**
   * Locks the organization's `admin` rows and the given member's row, in id order, for the rest of
   * the transaction; a row holding no product role is left out.
   */
  lockMembersForRoleChange(
    executor: Executor,
    organizationId: string,
    memberId: string,
  ): Promise<StoredMember[]>;
  setMemberRole(
    executor: Executor,
    organizationId: string,
    memberId: string,
    role: Role,
  ): Promise<void>;
}

export interface AuthAdmin {
  ensureUser(input: { email: string; password: string; name: string }): Promise<string>;
  ensureOrganization(input: { slug: string; name: string; creatorUserId: string }): Promise<string>;
  ensureMember(input: { organizationId: string; userId: string; role: Role }): Promise<void>;
}

export interface AuthModule {
  readonly port: AuthPort;
  readonly admin: AuthAdmin;
  readonly csrf: CsrfTokens;
  handler(request: Request): Promise<Response>;
}

export interface AuthOptions {
  db: Database;
  secret: string;
  appBaseUrl: string;
  /** Without one, as in a script or a test, what Better Auth reports is dropped. */
  logger?: Logger;
}

type BetterAuthLogger = NonNullable<BetterAuthOptions['logger']>;

/**
 * Better Auth writes to the console by default: whole errors, with the query and its values. Here
 * its text never passes. A failed sign-in has its own line, so of the warnings only the one about
 * the secret is kept.
 */
function betterAuthLogger(logger: Logger | undefined): BetterAuthLogger {
  if (!logger) return { disabled: true };
  const log = logger.child({ component: 'auth' } satisfies LogFields);
  return {
    level: 'warn',
    log(level, message, ...details: unknown[]) {
      if (level === 'error') {
        const failure = details.find((detail) => detail instanceof Error);
        log.error(failure ? describeFailure(failure) : {}, 'better auth reported an error');
      } else if (level === 'warn' && message.includes('low-entropy')) {
        log.warn('BETTER_AUTH_SECRET is weak: use a randomly generated one');
      }
    },
  };
}

/** The bound of `Member.email` in `contracts`. */
const MEMBER_EMAIL_MAX = 320;

const memberColumns = {
  id: member.id,
  userId: member.userId,
  name: user.name,
  email: user.email,
  role: member.role,
};

function withProductRole<T extends { role: string }>(
  rows: readonly T[],
): (Omit<T, 'role'> & { role: Role })[] {
  return rows.flatMap((row) => {
    const role = Role.safeParse(row.role);
    return role.success ? [{ ...row, role: role.data }] : [];
  });
}

const accessControl = createAccessControl(defaultStatements);
const noOrganizationPermissions = accessControl.newRole({});

function createBetterAuth({ db, secret, appBaseUrl, logger }: AuthOptions) {
  return betterAuth({
    logger: betterAuthLogger(logger),
    // Otherwise its router prints an unexpected error; thrown, it reaches the API's error handler.
    onAPIError: { throw: true },
    appName: 'CaseLens',
    basePath: AUTH_BASE_PATH,
    baseURL: appBaseUrl,
    secret,
    trustedOrigins: [appBaseUrl],
    database: drizzleAdapter(db, { provider: 'pg', schema: authSchema }),
    emailAndPassword: { enabled: true },
    disabledPaths: ['/sign-up/email'],
    advanced: { disableOriginCheck: false, disableCSRFCheck: false },
    telemetry: { enabled: false },
    // On in production by default, keyed on `x-forwarded-for` or one shared bucket; the API's own
    // limiter counts sign-in instead (ADR 0014, D2).
    rateLimit: { enabled: false },
    plugins: [
      organizationPlugin({
        ac: accessControl,
        roles: {
          tier1: noOrganizationPermissions,
          tier2: noOrganizationPermissions,
          manager: noOrganizationPermissions,
          admin: noOrganizationPermissions,
        },
        creatorRole: 'admin',
        allowUserToCreateOrganization: false,
      }),
    ],
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const memberships = await db
              .select({ organizationId: member.organizationId })
              .from(member)
              .where(eq(member.userId, session.userId))
              .limit(2);
            const [only] = memberships;
            if (memberships.length !== 1 || only === undefined) return;
            return { data: { ...session, activeOrganizationId: only.organizationId } };
          },
        },
      },
    },
  });
}

export function createAuth(options: AuthOptions): AuthModule {
  const { db } = options;
  const auth = createBetterAuth(options);

  const principalOf = async (
    userId: string,
    organizationId: string | null | undefined,
  ): Promise<Principal | null> => {
    if (!organizationId) return null;
    const [membership] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
      .limit(1);
    const role = Role.safeParse(membership?.role);
    return role.success ? { userId, organizationId, role: role.data } : null;
  };

  const resolveSession: AuthPort['resolveSession'] = async (request) => {
    const result = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!result) return null;
    return {
      id: result.session.id,
      expiresAt: result.session.expiresAt,
      principal: await principalOf(result.user.id, result.session.activeOrganizationId),
      userName: result.user.name,
    };
  };

  const port: AuthPort = {
    resolveSession,

    async resolvePrincipal(request) {
      return (await resolveSession(request))?.principal ?? null;
    },

    async getOrganization(organizationId) {
      const [found] = await db
        .select({ id: organization.id, name: organization.name, slug: organization.slug })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .limit(1);
      return found ?? null;
    },

    async findMember(organizationId, userId) {
      const [found] = await db
        .select({ userId: member.userId, name: user.name, role: member.role })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
        .limit(1);
      const role = Role.safeParse(found?.role);
      if (!found || !role.success) return null;
      return { userId: found.userId, name: found.name, role: role.data };
    },

    async listMembers(organizationId, limit) {
      const rows = await db
        .select(memberColumns)
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(eq(member.organizationId, organizationId))
        .orderBy(asc(user.name), asc(member.id))
        .limit(limit);
      return withProductRole(rows);
    },

    async lockMembersForRoleChange(executor, organizationId, memberId) {
      const rows = await executor
        .select(memberColumns)
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(
          and(
            eq(member.organizationId, organizationId),
            sql`(${member.role} = 'admin' or ${member.id} = ${memberId})`,
          ),
        )
        .orderBy(asc(member.id))
        .for('update', { of: member });
      return withProductRole(rows);
    },

    async setMemberRole(executor, organizationId, memberId, role) {
      await executor
        .update(member)
        .set({ role })
        .where(and(eq(member.organizationId, organizationId), eq(member.id, memberId)));
    },
  };

  const admin: AuthAdmin = {
    async ensureUser({ email, password, name }) {
      const context = await auth.$context;
      const existing = await context.internalAdapter.findUserByEmail(email);
      if (existing) return existing.user.id;
      assertMemberName(name);
      if (email.length > MEMBER_EMAIL_MAX) {
        throw new Error(`An email may hold at most ${String(MEMBER_EMAIL_MAX)} characters`);
      }
      const created = await auth.api.signUpEmail({ body: { email, password, name } });
      return created.user.id;
    },

    async ensureOrganization({ slug, name, creatorUserId }) {
      const [existing] = await db
        .select({ id: organization.id })
        .from(organization)
        .where(eq(organization.slug, slug))
        .limit(1);
      if (existing) return existing.id;
      const created = await auth.api.createOrganization({
        body: { name, slug, userId: creatorUserId },
      });
      return created.id;
    },

    async ensureMember({ organizationId, userId, role }) {
      const [existing] = await db
        .select({ role: member.role })
        .from(member)
        .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
        .limit(1);
      if (existing) {
        if (existing.role !== role) {
          throw new Error(`User already has role ${existing.role} in this organization`);
        }
        return;
      }
      await auth.api.addMember({ body: { organizationId, userId, role } });
    },
  };

  return {
    port,
    admin,
    csrf: createCsrfTokens({ secret: options.secret, appBaseUrl: options.appBaseUrl }),
    handler: (request) => auth.handler(request),
  };
}
