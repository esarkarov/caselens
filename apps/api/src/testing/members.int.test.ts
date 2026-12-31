import { randomUUID } from 'node:crypto';

import {
  ListAuditResponse,
  ListMembersResponse,
  MeResponse,
  MemberResponse,
  ROLES,
  type Member,
  type Role,
} from '@caselens/contracts';
import { and, asc, auditLog, eq, inArray, member, user } from '@caselens/db';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAuditService } from '../features/audit';
import { createMembersService } from '../features/organizations';
import { AppError } from '../platform/errors';
import { API_PREFIX } from '../platform/http';
import { REQUEST_ID_HEADER } from '../platform/logging';
import {
  TEST_PASSWORD,
  browserHeaders,
  createHarness,
  createTenant,
  get,
  signIn,
  type Harness,
  type Tenant,
} from './integration';

const MEMBERS = `${API_PREFIX}/members`;
const ROLE_CHANGED = 'member.role_changed';
const ROLE_CHANGE_REFUSED = 'member.role_change_refused';

describe('members: list and role change', () => {
  let harness: Harness;
  const cookies = new Map<string, Promise<string>>();

  const cookieOf = (tenant: Tenant, role: Role): Promise<string> => {
    const { email } = tenant.users[role];
    const cached = cookies.get(email) ?? signIn(harness, email);
    cookies.set(email, cached);
    return cached;
  };

  const patch = (
    url: string,
    cookie: string,
    payload: unknown,
    origin: string | null = harness.config.auth.appBaseUrl,
  ): Promise<LightMyRequestResponse> =>
    harness.app.inject({
      method: 'PATCH',
      url,
      headers: { ...browserHeaders(harness, cookie), ...(origin === null ? {} : { origin }) },
      payload: payload as Record<string, unknown>,
    });

  const listAs = async (tenant: Tenant, role: Role = 'admin'): Promise<Member[]> => {
    const response = await get(harness, MEMBERS, await cookieOf(tenant, role));
    expect(response.statusCode, response.body).toBe(200);
    return ListMembersResponse.parse(response.json()).members;
  };

  const memberIdOf = async (tenant: Tenant, userId: string): Promise<string> => {
    const [row] = await harness.database.db
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, tenant.organizationId), eq(member.userId, userId)));
    if (!row) throw new Error('No member row');
    return row.id;
  };

  const storedRole = async (memberId: string): Promise<string | undefined> => {
    const [row] = await harness.database.db
      .select({ role: member.role })
      .from(member)
      .where(eq(member.id, memberId));
    return row?.role;
  };

  const changeRole = async (
    tenant: Tenant,
    actor: Role,
    memberId: string,
    role: unknown,
  ): Promise<LightMyRequestResponse> =>
    patch(`${MEMBERS}/${memberId}`, await cookieOf(tenant, actor), { role });

  const roleChanges = (organizationId: string) =>
    harness.database.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.organizationId, organizationId), eq(auditLog.type, ROLE_CHANGED)));

  const refusals = (organizationId: string) =>
    harness.database.db
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.organizationId, organizationId), eq(auditLog.type, ROLE_CHANGE_REFUSED)),
      )
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id));

  /** A second admin in the tenant, signed in with its own cookie. */
  const addAdmin = async (tenant: Tenant) => {
    const email = `admin2-${randomUUID().slice(0, 8)}@it.example`;
    const userId = await harness.auth.admin.ensureUser({
      email,
      password: TEST_PASSWORD,
      name: `second admin ${email}`,
    });
    await harness.auth.admin.ensureMember({
      organizationId: tenant.organizationId,
      userId,
      role: 'admin',
    });
    return { userId, cookie: await signIn(harness, email) };
  };

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  describe('reading', () => {
    it('lists every member of the organization to an admin, with the decided fields', async () => {
      const tenant = await createTenant(harness);

      const members = await listAs(tenant);

      expect(
        members.map(({ userId, email, role }) => ({ userId, email, role })).sort(byRole),
      ).toEqual(
        ROLES.map((role) => ({
          userId: tenant.users[role].id,
          email: tenant.users[role].email,
          role,
        })).sort(byRole),
      );
      for (const listed of members) {
        expect(listed.id).toBe(await memberIdOf(tenant, listed.userId));
        expect(Object.keys(listed).sort()).toEqual(['email', 'id', 'name', 'role', 'userId']);
      }
    });

    it.each(['tier1', 'tier2', 'manager'] as const)('refuses %s with 403', async (role) => {
      const tenant = await createTenant(harness);

      const response = await get(harness, MEMBERS, await cookieOf(tenant, role));

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    });

    it('refuses a request without a session with 401', async () => {
      expect((await get(harness, MEMBERS)).statusCode).toBe(401);
    });

    it('shows only the caller organization', async () => {
      const ours = await createTenant(harness);
      const theirs = await createTenant(harness);

      const listed = (await listAs(ours)).map((entry) => entry.userId);

      for (const role of ROLES) {
        expect(listed).toContain(ours.users[role].id);
        expect(listed).not.toContain(theirs.users[role].id);
      }
    });

    it('cuts a stored name over 200 characters at read time', async () => {
      const tenant = await createTenant(harness);
      const long = 'Member with a very long name '.repeat(10);
      await harness.database.db
        .update(user)
        .set({ name: long })
        .where(eq(user.id, tenant.users.tier2.id));

      const listed = (await listAs(tenant)).find((entry) => entry.userId === tenant.users.tier2.id);

      expect(listed?.name).toBe(`${long.slice(0, 199)}…`);
    });

    it('answers 400, never a cut list, above the cap', async () => {
      const tenant = await createTenant(harness);
      const principal = {
        userId: tenant.users.admin.id,
        organizationId: tenant.organizationId,
        role: 'admin' as const,
      };
      const deps = {
        members: harness.auth.port,
        audit: createAuditService(harness.database.db),
      };

      const atCap = createMembersService(harness.database.db, deps, { membersMax: 4 });
      const belowCap = createMembersService(harness.database.db, deps, { membersMax: 3 });

      expect((await atCap.list(principal)).members).toHaveLength(4);
      const refusal = await belowCap.list(principal).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(AppError);
      expect(refusal).toMatchObject({ code: 'validation_failed', statusCode: 400 });
    });
  });

  describe('changing a role', () => {
    it('changes a tier1 member to tier2, answers the member and audits the change', async () => {
      const tenant = await createTenant(harness);
      const memberId = await memberIdOf(tenant, tenant.users.tier1.id);

      const response = await changeRole(tenant, 'admin', memberId, 'tier2');

      expect(response.statusCode, response.body).toBe(200);
      expect(MemberResponse.parse(response.json()).member).toMatchObject({
        id: memberId,
        userId: tenant.users.tier1.id,
        email: tenant.users.tier1.email,
        role: 'tier2',
      });
      expect(await storedRole(memberId)).toBe('tier2');
      const rows = await roleChanges(tenant.organizationId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actorUserId: tenant.users.admin.id,
        subjectType: 'member',
        subjectId: memberId,
        sessionId: null,
        requestId: response.headers[REQUEST_ID_HEADER],
        details: { from: 'tier1', to: 'tier2' },
      });
    });

    it('applies the new role on the member’s next request, in the same session', async () => {
      const tenant = await createTenant(harness);
      const memberCookie = await cookieOf(tenant, 'tier1');
      const memberId = await memberIdOf(tenant, tenant.users.tier1.id);
      expect((await get(harness, `${API_PREFIX}/approvals`, memberCookie)).statusCode).toBe(403);

      expect((await changeRole(tenant, 'admin', memberId, 'tier2')).statusCode).toBe(200);

      const me = await get(harness, `${API_PREFIX}/me`, memberCookie);
      expect(MeResponse.parse(me.json()).principal.role).toBe('tier2');
      expect((await get(harness, `${API_PREFIX}/approvals`, memberCookie)).statusCode).toBe(200);

      expect((await changeRole(tenant, 'admin', memberId, 'tier1')).statusCode).toBe(200);
      expect((await get(harness, `${API_PREFIX}/approvals`, memberCookie)).statusCode).toBe(403);
    });

    it('reads the audit row through the API: details for a manager, metadata for an admin', async () => {
      const tenant = await createTenant(harness);
      const memberId = await memberIdOf(tenant, tenant.users.tier2.id);
      expect((await changeRole(tenant, 'admin', memberId, 'manager')).statusCode).toBe(200);
      const url = `${API_PREFIX}/audit?type=${ROLE_CHANGED}`;

      const asManager = ListAuditResponse.parse(
        (await get(harness, url, await cookieOf(tenant, 'manager'))).json(),
      ).items;
      const asAdmin = ListAuditResponse.parse(
        (await get(harness, url, await cookieOf(tenant, 'admin'))).json(),
      ).items;

      expect(asManager).toHaveLength(1);
      expect(asManager[0]).toMatchObject({
        type: ROLE_CHANGED,
        actor: { userId: tenant.users.admin.id },
        subjectType: 'member',
        subjectId: memberId,
        sessionId: null,
        caseId: null,
        details: { from: 'tier2', to: 'manager' },
      });
      expect(asAdmin).toHaveLength(1);
      expect(asAdmin[0]).toMatchObject({ subjectId: memberId, details: {} });
    });

    it('answers 200 without a write or an audit row when the role is already the one asked', async () => {
      const tenant = await createTenant(harness);
      const memberId = await memberIdOf(tenant, tenant.users.tier2.id);

      const response = await changeRole(tenant, 'admin', memberId, 'tier2');

      expect(response.statusCode).toBe(200);
      expect(MemberResponse.parse(response.json()).member.role).toBe('tier2');
      expect(await roleChanges(tenant.organizationId)).toEqual([]);
    });

    it('answers 200 to the same change sent again, and writes nothing a second time', async () => {
      const tenant = await createTenant(harness);
      const memberId = await memberIdOf(tenant, tenant.users.tier1.id);
      expect((await changeRole(tenant, 'admin', memberId, 'tier2')).statusCode).toBe(200);
      const once = await roleChanges(tenant.organizationId);
      expect(once).toHaveLength(1);

      const again = await changeRole(tenant, 'admin', memberId, 'tier2');

      expect(again.statusCode, again.body).toBe(200);
      expect(await storedRole(memberId)).toBe('tier2');
      expect(await roleChanges(tenant.organizationId)).toEqual(once);
      expect(await refusals(tenant.organizationId)).toEqual([]);
    });

    it.each(['tier1', 'tier2', 'manager'] as const)(
      'refuses %s with 403, changes nothing and audits the refusal without the requested member',
      async (role) => {
        const tenant = await createTenant(harness);
        const memberId = await memberIdOf(tenant, tenant.users.tier1.id);

        const response = await changeRole(tenant, role, memberId, 'manager');

        expect(response.statusCode).toBe(403);
        expect(await storedRole(memberId)).toBe('tier1');
        expect(await roleChanges(tenant.organizationId)).toEqual([]);
        const refused = await refusals(tenant.organizationId);
        expect(refused).toHaveLength(1);
        expect(refused[0]).toMatchObject({
          actorUserId: tenant.users[role].id,
          subjectType: 'organization',
          subjectId: tenant.organizationId,
          sessionId: null,
          requestId: response.headers[REQUEST_ID_HEADER],
          details: { reason: 'not_admin', to: 'manager' },
        });
        expect(JSON.stringify(refused[0])).not.toContain(memberId);
      },
    );

    it('audits a refused change of one’s own role and of the last admin, kept after the rollback', async () => {
      const tenant = await createTenant(harness);
      const ownId = await memberIdOf(tenant, tenant.users.admin.id);

      const last = await changeRole(tenant, 'admin', ownId, 'tier1');
      await addAdmin(tenant);
      const own = await changeRole(tenant, 'admin', ownId, 'manager');

      expect([last.statusCode, own.statusCode]).toEqual([409, 409]);
      expect(await storedRole(ownId)).toBe('admin');
      expect(await roleChanges(tenant.organizationId)).toEqual([]);
      const refused = await refusals(tenant.organizationId);
      expect(
        refused.map((row) => [row.requestId, row.subjectType, row.subjectId, row.details]),
      ).toEqual([
        [
          last.headers[REQUEST_ID_HEADER],
          'member',
          ownId,
          { reason: 'last_admin', from: 'admin', to: 'tier1' },
        ],
        [
          own.headers[REQUEST_ID_HEADER],
          'member',
          ownId,
          { reason: 'own_role', from: 'admin', to: 'manager' },
        ],
      ]);
      expect(refused.every((row) => row.actorUserId === tenant.users.admin.id)).toBe(true);
    });

    it('shows a refusal to a manager with its details and to an admin as metadata only', async () => {
      const tenant = await createTenant(harness);
      const lastId = await memberIdOf(tenant, tenant.users.admin.id);
      expect((await changeRole(tenant, 'admin', lastId, 'tier2')).statusCode).toBe(409);
      expect((await changeRole(tenant, 'tier2', lastId, 'manager')).statusCode).toBe(403);
      const url = `${API_PREFIX}/audit?type=${ROLE_CHANGE_REFUSED}`;

      const read = async (role: Role) =>
        ListAuditResponse.parse((await get(harness, url, await cookieOf(tenant, role))).json())
          .items;
      const asManager = await read('manager');
      const asAdmin = await read('admin');

      expect(asManager.map((entry) => [entry.subjectType, entry.details])).toEqual([
        ['organization', { reason: 'not_admin', to: 'manager' }],
        ['member', { reason: 'last_admin', from: 'admin', to: 'tier2' }],
      ]);
      expect(asAdmin.map((entry) => [entry.subjectType, entry.subjectId, entry.details])).toEqual([
        ['organization', tenant.organizationId, {}],
        ['member', lastId, {}],
      ]);
    });

    it('refuses a change of one’s own role with 409', async () => {
      const tenant = await createTenant(harness);
      await addAdmin(tenant);
      const ownId = await memberIdOf(tenant, tenant.users.admin.id);

      const response = await changeRole(tenant, 'admin', ownId, 'manager');

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        error: { code: 'conflict', message: 'You cannot change your own role' },
      });
      expect(await storedRole(ownId)).toBe('admin');
      expect(await roleChanges(tenant.organizationId)).toEqual([]);
    });

    it('refuses to demote the last admin with 409', async () => {
      const tenant = await createTenant(harness);
      const lastId = await memberIdOf(tenant, tenant.users.admin.id);

      const response = await changeRole(tenant, 'admin', lastId, 'tier1');

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        error: { code: 'conflict', message: 'The organization must keep at least one admin' },
      });
      expect(await storedRole(lastId)).toBe('admin');
      expect(await roleChanges(tenant.organizationId)).toEqual([]);
    });

    it('lets one admin demote another while a second admin remains', async () => {
      const tenant = await createTenant(harness);
      const second = await addAdmin(tenant);
      const secondId = await memberIdOf(tenant, second.userId);

      const response = await changeRole(tenant, 'admin', secondId, 'manager');

      expect(response.statusCode).toBe(200);
      expect(await storedRole(secondId)).toBe('manager');
    });

    it('lets exactly one of two concurrent demotions of the last two admins pass, without a deadlock', async () => {
      const tenant = await createTenant(harness);
      const second = await addAdmin(tenant);
      const firstId = await memberIdOf(tenant, tenant.users.admin.id);
      const secondId = await memberIdOf(tenant, second.userId);
      const firstCookie = await cookieOf(tenant, 'admin');

      for (let round = 0; round < 5; round += 1) {
        await harness.database.db
          .update(member)
          .set({ role: 'admin' })
          .where(inArray(member.id, [firstId, secondId]));

        const answers = await Promise.all([
          patch(`${MEMBERS}/${secondId}`, firstCookie, { role: 'tier2' }),
          patch(`${MEMBERS}/${firstId}`, second.cookie, { role: 'tier2' }),
        ]);

        const statuses = answers.map((answer) => answer.statusCode).sort();
        expect(statuses[0], `round ${String(round)}`).toBe(200);
        expect([403, 409], `round ${String(round)}`).toContain(statuses[1]);
        const admins = await harness.database.db
          .select({ id: member.id })
          .from(member)
          .where(and(eq(member.organizationId, tenant.organizationId), eq(member.role, 'admin')));
        expect(admins, `round ${String(round)}`).toHaveLength(1);
      }
      expect(await roleChanges(tenant.organizationId)).toHaveLength(5);
    });

    it('holds two demotions of the last two admins at the lock: one 200, one 409, no deadlock', async () => {
      const tenant = await createTenant(harness);
      const second = await addAdmin(tenant);
      const firstId = await memberIdOf(tenant, tenant.users.admin.id);
      const secondId = await memberIdOf(tenant, second.userId);
      const admin = (userId: string) => ({
        userId,
        organizationId: tenant.organizationId,
        role: 'admin' as const,
      });
      const { port } = harness.auth;

      for (let round = 0; round < 5; round += 1) {
        await harness.database.db
          .update(member)
          .set({ role: 'admin' })
          .where(inArray(member.id, [firstId, secondId]));
        let arrived = 0;
        let release = (): void => undefined;
        const bothInTransactions = new Promise<void>((resolve) => {
          release = resolve;
        });
        const service = createMembersService(harness.database.db, {
          members: {
            listMembers: (...args) => port.listMembers(...args),
            setMemberRole: (...args) => port.setMemberRole(...args),
            async lockMembersForRoleChange(...args) {
              arrived += 1;
              if (arrived === 2) release();
              await bothInTransactions;
              return port.lockMembersForRoleChange(...args);
            },
          },
          audit: createAuditService(harness.database.db),
        });

        const outcomes = await Promise.allSettled([
          service.changeRole(
            admin(tenant.users.admin.id),
            secondId,
            'tier2',
            `race-a-${String(round)}`,
          ),
          service.changeRole(admin(second.userId), firstId, 'tier2', `race-b-${String(round)}`),
        ]);

        const passed = outcomes.filter((outcome) => outcome.status === 'fulfilled');
        const refused = outcomes.flatMap((outcome): unknown[] =>
          outcome.status === 'rejected' ? [outcome.reason] : [],
        );
        expect(passed, `round ${String(round)}`).toHaveLength(1);
        expect(refused, `round ${String(round)}`).toHaveLength(1);
        expect(refused[0]).toBeInstanceOf(AppError);
        expect(refused[0]).toMatchObject({
          statusCode: 409,
          message: 'The organization must keep at least one admin',
        });
        const admins = await harness.database.db
          .select({ id: member.id })
          .from(member)
          .where(and(eq(member.organizationId, tenant.organizationId), eq(member.role, 'admin')));
        expect(admins, `round ${String(round)}`).toHaveLength(1);
      }
      expect(await roleChanges(tenant.organizationId)).toHaveLength(5);
    });
  });

  describe('two organizations and bad requests', () => {
    it('answers 404 for a member of another organization and leaves it unchanged', async () => {
      const ours = await createTenant(harness);
      const theirs = await createTenant(harness);
      const foreignId = await memberIdOf(theirs, theirs.users.tier1.id);

      const response = await changeRole(ours, 'admin', foreignId, 'manager');

      expect(response.statusCode).toBe(404);
      expect(await storedRole(foreignId)).toBe('tier1');
      expect(await roleChanges(ours.organizationId)).toEqual([]);
      expect(await roleChanges(theirs.organizationId)).toEqual([]);
      expect(await refusals(ours.organizationId)).toEqual([]);
      expect(await refusals(theirs.organizationId)).toEqual([]);
    });

    it('answers 404 for an unknown member', async () => {
      const tenant = await createTenant(harness);

      const response = await changeRole(tenant, 'admin', randomUUID(), 'manager');

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
      expect(await refusals(tenant.organizationId)).toEqual([]);
    });

    it.each<[string, unknown]>([
      ['a role outside the four', { role: 'owner' }],
      ['two roles', { role: 'tier1,admin' }],
      ['no role', {}],
      ['another field', { role: 'tier2', name: 'Renamed' }],
      ['a list', { role: ['tier2'] }],
    ])('answers 400 for %s', async (_case, body) => {
      const tenant = await createTenant(harness);
      const memberId = await memberIdOf(tenant, tenant.users.tier1.id);

      const response = await patch(`${MEMBERS}/${memberId}`, await cookieOf(tenant, 'admin'), body);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_failed' } });
      expect(await storedRole(memberId)).toBe('tier1');
      expect(await refusals(tenant.organizationId)).toEqual([]);
    });

    it('refuses an id longer than the route takes, before any lookup', async () => {
      const tenant = await createTenant(harness);

      const response = await changeRole(tenant, 'admin', 'm'.repeat(129), 'tier2');

      expect(response.statusCode).toBe(414);
      expect(await roleChanges(tenant.organizationId)).toEqual([]);
    });

    it('refuses a change without the allowed origin with 403', async () => {
      const tenant = await createTenant(harness);
      const memberId = await memberIdOf(tenant, tenant.users.tier1.id);

      const response = await patch(
        `${MEMBERS}/${memberId}`,
        await cookieOf(tenant, 'admin'),
        { role: 'tier2' },
        null,
      );

      expect(response.statusCode).toBe(403);
      expect(await storedRole(memberId)).toBe('tier1');
    });

    it('refuses to create an account whose email is over 320 characters', async () => {
      const email = `${'e'.repeat(309)}@example.com`;

      await expect(
        harness.auth.admin.ensureUser({ email, password: TEST_PASSWORD, name: 'Long email' }),
      ).rejects.toThrow(/at most 320/);
    });
  });
});

function byRole(a: { role: Role }, b: { role: Role }): number {
  return ROLES.indexOf(a.role) - ROLES.indexOf(b.role);
}
