import { ListCasesResponse, type Role } from '@caselens/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createHarness,
  createTenant,
  get,
  insertCase,
  signIn,
  type Harness,
  type Tenant,
} from './integration';

type CaseRole = Exclude<Role, 'admin'>;

interface Organization {
  readonly tenant: Tenant;
  readonly assigned: Readonly<Record<CaseRole, string>>;
  readonly unassigned: string;
  readonly cookies: Readonly<Record<Role, string>>;
}

const LIST = '/api/v1/cases?limit=100';

describe('"Assigned to me" on the case list (ADR 0013, ADR 0007 case visibility)', () => {
  let harness: Harness;
  let a: Organization;
  let b: Organization;

  async function organization(): Promise<Organization> {
    const tenant = await createTenant(harness);
    const org = tenant.organizationId;
    const assigned = {
      tier1: await insertCase(harness, org, { assigneeUserId: tenant.users.tier1.id }),
      tier2: await insertCase(harness, org, { assigneeUserId: tenant.users.tier2.id }),
      manager: await insertCase(harness, org, { assigneeUserId: tenant.users.manager.id }),
    };
    const unassigned = await insertCase(harness, org, { assigneeUserId: null });
    const cookies = {
      tier1: await signIn(harness, tenant.users.tier1.email),
      tier2: await signIn(harness, tenant.users.tier2.email),
      manager: await signIn(harness, tenant.users.manager.email),
      admin: await signIn(harness, tenant.users.admin.email),
    };
    return { tenant, assigned, unassigned, cookies };
  }

  async function listed(cookie: string, assignee?: string): Promise<string[]> {
    const url = assignee === undefined ? LIST : `${LIST}&assignee=${encodeURIComponent(assignee)}`;
    const response = await get(harness, url, cookie);
    expect(response.statusCode, response.body).toBe(200);
    return ListCasesResponse.parse(response.json())
      .items.map((item) => item.id)
      .sort();
  }

  const everyCase = (org: Organization) => [...Object.values(org.assigned), org.unassigned].sort();

  beforeAll(async () => {
    harness = await createHarness();
    a = await organization();
    b = await organization();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('shows tier1 only their assigned case, with or without the filter', async () => {
    expect(await listed(a.cookies.tier1)).toEqual([a.assigned.tier1]);
    expect(await listed(a.cookies.tier1, a.tenant.users.tier1.id)).toEqual([a.assigned.tier1]);
  });

  it('never shows tier1 a case assigned to someone else, even when they ask for it', async () => {
    for (const role of ['tier2', 'manager'] as const) {
      expect(await listed(a.cookies.tier1, a.tenant.users[role].id)).toEqual([]);
    }
  });

  it.each(['tier2', 'manager'] as const)(
    'shows %s every case of the organization without the filter',
    async (role) => {
      expect(await listed(a.cookies[role])).toEqual(everyCase(a));
    },
  );

  it.each(['tier2', 'manager'] as const)(
    'narrows %s to the cases assigned to them with the filter',
    async (role) => {
      const ids = await listed(a.cookies[role], a.tenant.users[role].id);

      expect(ids).toEqual([a.assigned[role]]);
      const others = everyCase(a).filter((id) => id !== a.assigned[role]);
      expect(ids.filter((id) => others.includes(id))).toEqual([]);
    },
  );

  it('keeps every returned case assigned to the person named in the filter', async () => {
    for (const role of ['tier2', 'manager'] as const) {
      const response = await get(
        harness,
        `${LIST}&assignee=${encodeURIComponent(a.tenant.users[role].id)}`,
        a.cookies[role],
      );
      const items = ListCasesResponse.parse(response.json()).items;
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((item) => item.assigneeUserId === a.tenant.users[role].id)).toBe(true);
    }
  });

  it('keeps the admin refusal with and without the filter', async () => {
    for (const url of [LIST, `${LIST}&assignee=${encodeURIComponent(a.tenant.users.admin.id)}`]) {
      const response = await get(harness, url, a.cookies.admin);
      expect(response.statusCode).toBe(403);
      expect(response.json<{ error: { code: string } }>().error.code).toBe('forbidden');
    }
  });

  it('keeps each organization to its own cases, with and without the filter', async () => {
    for (const [mine, other] of [
      [a, b],
      [b, a],
    ] as const) {
      for (const role of ['tier2', 'manager'] as const) {
        expect(await listed(mine.cookies[role])).toEqual(everyCase(mine));
        expect(await listed(mine.cookies[role], mine.tenant.users[role].id)).toEqual([
          mine.assigned[role],
        ]);
        expect(await listed(mine.cookies[role], other.tenant.users[role].id)).toEqual([]);
      }
      expect(await listed(mine.cookies.tier1, other.tenant.users.tier1.id)).toEqual([]);
    }
  });
});
