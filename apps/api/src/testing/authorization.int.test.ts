import { ListCasesResponse, type Role } from '@caselens/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createServices, insertActivePolicy } from './fixtures';
import {
  createHarness,
  createTenant,
  get,
  insertCase,
  signIn,
  type Harness,
  type Tenant,
} from './integration';

type Caller = Role | 'anonymous';
type Target =
  'list' | 'ownCase' | 'otherCase' | 'unassignedCase' | 'policies' | 'policy' | 'dataset';

const EXPECTED: Readonly<Record<Caller, Readonly<Record<Target, number>>>> = {
  tier1: {
    list: 200,
    ownCase: 200,
    otherCase: 404,
    unassignedCase: 404,
    policies: 200,
    policy: 200,
    dataset: 404,
  },
  tier2: {
    list: 200,
    ownCase: 200,
    otherCase: 200,
    unassignedCase: 200,
    policies: 200,
    policy: 200,
    dataset: 200,
  },
  manager: {
    list: 200,
    ownCase: 200,
    otherCase: 200,
    unassignedCase: 200,
    policies: 200,
    policy: 200,
    dataset: 200,
  },
  admin: {
    list: 403,
    ownCase: 403,
    otherCase: 403,
    unassignedCase: 403,
    policies: 200,
    policy: 200,
    dataset: 403,
  },
  anonymous: {
    list: 401,
    ownCase: 401,
    otherCase: 401,
    unassignedCase: 401,
    policies: 401,
    policy: 401,
    dataset: 401,
  },
};

const ERROR_CODES: Readonly<Record<number, string>> = {
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
};

describe('authorization matrix (spec 3.5, ADR 0007 case visibility)', () => {
  let harness: Harness;
  let tenant: Tenant;
  let urls: Record<Target, string>;
  const cookies = new Map<Caller, string | undefined>();
  let tier1CaseId: string;

  beforeAll(async () => {
    harness = await createHarness();
    const services = createServices(harness);
    tenant = await createTenant(harness);
    const org = tenant.organizationId;
    tier1CaseId = await insertCase(harness, org, { assigneeUserId: tenant.users.tier1.id });
    const tier2CaseId = await insertCase(harness, org, { assigneeUserId: tenant.users.tier2.id });
    const unassignedCaseId = await insertCase(harness, org, { assigneeUserId: null });
    const session = await services.sessions.getOrCreateSession(
      org,
      tier2CaseId,
      tenant.users.tier2.id,
    );
    const dataset = await services.datasets.createDataset(org, {
      sessionId: session.id,
      toolName: 't',
      columns: [{ key: 'k', label: 'K' }],
      rows: [{ k: 'v' }],
    });
    const policyId = await insertActivePolicy(harness, org);
    urls = {
      list: '/api/v1/cases',
      ownCase: `/api/v1/cases/${tier1CaseId}`,
      otherCase: `/api/v1/cases/${tier2CaseId}`,
      unassignedCase: `/api/v1/cases/${unassignedCaseId}`,
      policies: '/api/v1/policies',
      policy: `/api/v1/policies/${policyId}`,
      dataset: `/api/v1/sessions/${session.id}/datasets/${dataset.id}`,
    };
    for (const role of ['tier1', 'tier2', 'manager', 'admin'] as const) {
      cookies.set(role, await signIn(harness, tenant.users[role].email));
    }
    cookies.set('anonymous', undefined);
  });

  afterAll(async () => {
    await harness.close();
  });

  const cells = (Object.keys(EXPECTED) as Caller[]).flatMap((caller) =>
    (Object.keys(EXPECTED[caller]) as Target[]).map(
      (target) => [caller, target, EXPECTED[caller][target]] as const,
    ),
  );

  it.each(cells)('%s GET %s -> %i', async (caller, target, status) => {
    const response = await get(harness, urls[target], cookies.get(caller));

    expect(response.statusCode, response.body).toBe(status);
    if (status >= 400) {
      expect(response.json<{ error: { code: string } }>().error.code).toBe(ERROR_CODES[status]);
    }
  });

  it('shows tier1 only the cases assigned to them', async () => {
    const own = ListCasesResponse.parse(
      (await get(harness, urls.list, cookies.get('tier1'))).json(),
    );
    expect(own.items.map((item) => item.id)).toEqual([tier1CaseId]);

    const filtered = await get(
      harness,
      `${urls.list}?assignee=${tenant.users.tier2.id}`,
      cookies.get('tier1'),
    );
    expect(ListCasesResponse.parse(filtered.json()).items).toEqual([]);
  });

  it('shows tier2 and manager every case in the organization', async () => {
    for (const role of ['tier2', 'manager'] as const) {
      const response = await get(harness, urls.list, cookies.get(role));
      expect(ListCasesResponse.parse(response.json()).items).toHaveLength(3);
    }
  });
});
