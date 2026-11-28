// Spike C: Better Auth configuration. `createAuth(db, schema)` receives the Drizzle instance
// from the db module (stand-in for @caselens/db) so Drizzle never leaks into the HTTP layer.
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { organization } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';

export const PRODUCT_ROLES = ['tier1', 'tier2', 'manager', 'admin'] as const;
export type ProductRole = (typeof PRODUCT_ROLES)[number];

const statement = {
  case: ['read', 'resolve'],
  action: ['propose', 'approve'],
  organization: ['update', 'delete'],
  member: ['create', 'update', 'delete'],
  invitation: ['create', 'cancel'],
} as const;
const ac = createAccessControl(statement);

export const roles = {
  tier1: ac.newRole({ case: ['read'], action: ['propose'] }),
  tier2: ac.newRole({ case: ['read', 'resolve'], action: ['propose'] }),
  manager: ac.newRole({ case: ['read', 'resolve'], action: ['propose', 'approve'] }),
  admin: ac.newRole({
    case: ['read', 'resolve'],
    action: ['propose', 'approve'],
    organization: ['update', 'delete'],
    member: ['create', 'update', 'delete'],
    invitation: ['create', 'cancel'],
  }),
};

export function createAuth(
  db: Parameters<typeof drizzleAdapter>[0],
  schema: Record<string, unknown>,
) {
  return betterAuth({
    appName: 'CaseLens spike',
    basePath: '/api/v1/auth',
    baseURL: 'http://127.0.0.1:3000',
    secret: 'spike-only-secret-value-at-least-32-chars',
    trustedOrigins: ['http://127.0.0.1:3000'],
    emailAndPassword: { enabled: true },
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    plugins: [organization({ ac, roles, creatorRole: 'admin' })],
  });
}
