import type { IncomingHttpHeaders } from 'node:http';

import { Role, type Organization, type Principal } from '@caselens/contracts';
import { and, authSchema, eq, member, organization, user, type Database } from '@caselens/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { fromNodeHeaders } from 'better-auth/node';
import { organization as organizationPlugin } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements } from 'better-auth/plugins/organization/access';

import { assertMemberName } from './member-name';

export const AUTH_BASE_PATH = '/api/v1/auth';

export interface OrganizationMember {
  readonly userId: string;
  readonly name: string;
  readonly role: Role;
}

export interface AuthPort {
  resolvePrincipal(request: { headers: IncomingHttpHeaders }): Promise<Principal | null>;
  getOrganization(organizationId: string): Promise<Organization | null>;
  /** The member's current name and role; `null` when absent or holding no product role. */
  findMember(organizationId: string, userId: string): Promise<OrganizationMember | null>;
}

export interface AuthAdmin {
  ensureUser(input: { email: string; password: string; name: string }): Promise<string>;
  ensureOrganization(input: { slug: string; name: string; creatorUserId: string }): Promise<string>;
  ensureMember(input: { organizationId: string; userId: string; role: Role }): Promise<void>;
}

export interface AuthModule {
  readonly port: AuthPort;
  readonly admin: AuthAdmin;
  handler(request: Request): Promise<Response>;
}

export interface AuthOptions {
  db: Database;
  secret: string;
  appBaseUrl: string;
}

const accessControl = createAccessControl(defaultStatements);
const noOrganizationPermissions = accessControl.newRole({});

function createBetterAuth({ db, secret, appBaseUrl }: AuthOptions) {
  return betterAuth({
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

  const port: AuthPort = {
    async resolvePrincipal(request) {
      const result = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
      const organizationId = result?.session.activeOrganizationId;
      if (!result || !organizationId) return null;
      const [membership] = await db
        .select({ role: member.role })
        .from(member)
        .where(and(eq(member.organizationId, organizationId), eq(member.userId, result.user.id)))
        .limit(1);
      const role = Role.safeParse(membership?.role);
      if (!role.success) return null;
      return { userId: result.user.id, organizationId, role: role.data };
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
  };

  const admin: AuthAdmin = {
    async ensureUser({ email, password, name }) {
      const context = await auth.$context;
      const existing = await context.internalAdapter.findUserByEmail(email);
      if (existing) return existing.user.id;
      assertMemberName(name);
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

  return { port, admin, handler: (request) => auth.handler(request) };
}
