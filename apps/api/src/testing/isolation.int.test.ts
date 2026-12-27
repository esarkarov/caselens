import { randomUUID } from 'node:crypto';

import {
  DEFAULT_ORGANIZATION_SETTINGS,
  ListCasesResponse,
  ListPoliciesResponse,
  newId,
} from '@caselens/contracts';
import { eq, organizationSettings, sessions as sessionsTable } from '@caselens/db';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withoutRequestId } from './api-support';
import { createServices, insertActivePolicy } from './fixtures';
import {
  browserHeaders,
  createHarness,
  createTenant,
  get,
  insertCase,
  signIn,
  type Harness,
  type Tenant,
} from './integration';

interface World {
  tenant: Tenant;
  caseId: string;
  sessionId: string;
  datasetId: string;
  policyId: string;
  cookie: string;
}

describe('tenant isolation between two organizations', () => {
  let harness: Harness;
  let services: ReturnType<typeof createServices>;
  let a: World;
  let b: World;

  const build = async (): Promise<World> => {
    const tenant = await createTenant(harness);
    const caseId = await insertCase(harness, tenant.organizationId, {
      assigneeUserId: tenant.users.tier1.id,
    });
    const session = await services.sessions.getOrCreateSession(
      tenant.organizationId,
      caseId,
      tenant.users.tier1.id,
    );
    const dataset = await services.datasets.createDataset(tenant.organizationId, {
      sessionId: session.id,
      toolName: 'getShipmentEvents',
      columns: [{ key: 'n', label: 'N' }],
      rows: [{ n: 1 }, { n: 2 }],
    });
    const policyId = await insertActivePolicy(harness, tenant.organizationId);
    const cookie = await signIn(harness, tenant.users.manager.email);
    return { tenant, caseId, sessionId: session.id, datasetId: dataset.id, policyId, cookie };
  };

  beforeAll(async () => {
    harness = await createHarness();
    services = createServices(harness);
    a = await build();
    b = await build();
    await harness.database.db.insert(organizationSettings).values({
      organizationId: a.tenant.organizationId,
      ...DEFAULT_ORGANIZATION_SETTINGS,
      runMaxSteps: 3,
    });
  });

  afterAll(async () => {
    await harness.close();
  });

  it('lists only the caller organization cases', async () => {
    const response = await get(harness, '/api/v1/cases?limit=100', a.cookie);
    const ids = ListCasesResponse.parse(response.json()).items.map((item) => item.id);

    expect(response.statusCode).toBe(200);
    expect(ids).toContain(a.caseId);
    expect(ids).not.toContain(b.caseId);
  });

  it('returns not_found for another organization case, and for a guessed id', async () => {
    for (const caseId of [b.caseId, newId('case')]) {
      const response = await get(harness, `/api/v1/cases/${caseId}`, a.cookie);
      expect(response.statusCode).toBe(404);
      expect(response.json<{ error: { code: string } }>().error.code).toBe('not_found');
    }
  });

  it('isolates policy versions', async () => {
    const list = await get(harness, '/api/v1/policies', a.cookie);
    const ids = ListPoliciesResponse.parse(list.json()).items.map((item) => item.id);
    expect(ids).toEqual([a.policyId]);

    for (const versionId of [b.policyId, newId('policyVersion')]) {
      expect((await get(harness, `/api/v1/policies/${versionId}`, a.cookie)).statusCode).toBe(404);
    }
    expect((await services.policy.getActiveVersion(a.tenant.organizationId))?.id).toBe(a.policyId);
  });

  it('reads per-role limits from the organization active policy only', async () => {
    const limit = (organizationId: string, role: 'tier1' | 'tier2' | 'manager' | 'admin') =>
      services.policy.getRefundLimitMinor(organizationId, role);

    expect(await limit(a.tenant.organizationId, 'tier1')).toBe(5_000);
    expect(await limit(a.tenant.organizationId, 'tier2')).toBe(50_000);
    expect(await limit(a.tenant.organizationId, 'manager')).toBe(500_000);
    expect(await limit(a.tenant.organizationId, 'admin')).toBe(0);

    const withoutPolicy = await createTenant(harness);
    expect(await limit(withoutPolicy.organizationId, 'manager')).toBe(0);
    expect(await services.policy.getActiveVersion(withoutPolicy.organizationId)).toBeNull();
  });

  it('denies dataset pages across organizations, including mixed and guessed ids', async () => {
    const own = await get(
      harness,
      `/api/v1/sessions/${a.sessionId}/datasets/${a.datasetId}`,
      a.cookie,
    );
    expect(own.statusCode).toBe(200);

    for (const [sessionId, datasetId] of [
      [b.sessionId, b.datasetId],
      [a.sessionId, b.datasetId],
      [b.sessionId, a.datasetId],
      [newId('session'), newId('dataset')],
    ] as const) {
      const response = await get(
        harness,
        `/api/v1/sessions/${sessionId}/datasets/${datasetId}`,
        a.cookie,
      );
      expect(response.statusCode).toBe(404);
    }
  });

  it('answers a hidden case, a missing session and a foreign session alike on every session route (D-26)', async () => {
    const hiddenCaseId = await insertCase(harness, a.tenant.organizationId, {
      assigneeUserId: a.tenant.users.tier2.id,
    });
    const hidden = await services.sessions.getOrCreateSession(
      a.tenant.organizationId,
      hiddenCaseId,
      a.tenant.users.tier2.id,
    );
    const hiddenDataset = await services.datasets.createDataset(a.tenant.organizationId, {
      sessionId: hidden.id,
      toolName: 'getShipmentEvents',
      columns: [{ key: 'n', label: 'N' }],
      rows: [{ n: 1 }],
    });
    const tier1 = await signIn(harness, a.tenant.users.tier1.email);
    const targets = [
      { sessionId: hidden.id, datasetId: hiddenDataset.id },
      { sessionId: newId('session'), datasetId: newId('dataset') },
      { sessionId: b.sessionId, datasetId: b.datasetId },
    ];
    const post = (url: string, body: unknown) =>
      harness.app.inject({
        method: 'POST',
        url,
        headers: {
          ...browserHeaders(harness, tier1),
          origin: harness.config.auth.appBaseUrl,
          'content-type': 'application/json',
        },
        payload: JSON.stringify(body),
      });
    const routes: Record<
      string,
      (target: (typeof targets)[number]) => Promise<LightMyRequestResponse>
    > = {
      dataset: ({ sessionId, datasetId }) =>
        get(harness, `/api/v1/sessions/${sessionId}/datasets/${datasetId}`, tier1),
      snapshot: ({ sessionId }) => get(harness, `/api/v1/sessions/${sessionId}/snapshot`, tier1),
      log: ({ sessionId }) => get(harness, `/api/v1/sessions/${sessionId}/log`, tier1),
      events: ({ sessionId }) => get(harness, `/api/v1/sessions/${sessionId}/events`, tier1),
      audit: ({ sessionId }) => get(harness, `/api/v1/sessions/${sessionId}/audit`, tier1),
      actions: ({ sessionId }) => get(harness, `/api/v1/sessions/${sessionId}/actions`, tier1),
      message: ({ sessionId }) =>
        post(`/api/v1/sessions/${sessionId}/messages`, {
          content: 'Where is the parcel?',
          clientMsgId: randomUUID(),
        }),
      interaction: ({ sessionId }) =>
        post(`/api/v1/sessions/${sessionId}/interactions`, {
          surfaceId: 'case-view',
          rev: 1,
          elementId: 'form',
          event: 'submit',
          route: 'agent',
          payload: { note: 'x' },
          clientEventId: randomUUID(),
        }),
      action: ({ sessionId }) =>
        post(`/api/v1/sessions/${sessionId}/actions`, {
          idempotencyKey: randomUUID(),
          surfaceId: 'case-view',
          elementId: 'note',
          args: { body: 'x' },
          surfaceRev: 1,
        }),
      decline: ({ sessionId }) =>
        post(`/api/v1/sessions/${sessionId}/actions/decline`, {
          surfaceId: 'case-view',
          rev: 1,
          elementId: 'refund',
          event: 'reject',
          route: 'agent',
          payload: { actionId: 'issueRefund', reason: 'x' },
          clientEventId: randomUUID(),
        }),
    };

    for (const [route, call] of Object.entries(routes)) {
      const [hiddenAnswer, missingAnswer, foreignAnswer] = (
        await Promise.all(targets.map(call))
      ).map(withoutRequestId);
      expect(missingAnswer, route).toMatchObject({ status: 404, error: { code: 'not_found' } });
      expect(hiddenAnswer, route).toEqual(missingAnswer);
      expect(foreignAnswer, route).toEqual(missingAnswer);
    }
  });

  it('refuses admin on the dataset route of its own session and hides a missing or foreign one (ADR 0007)', async () => {
    const admin = await signIn(harness, a.tenant.users.admin.email);
    const dataset = (sessionId: string, datasetId: string) =>
      get(harness, `/api/v1/sessions/${sessionId}/datasets/${datasetId}`, admin).then(
        withoutRequestId,
      );

    const own = await dataset(a.sessionId, a.datasetId);
    const missing = await dataset(newId('session'), newId('dataset'));
    const foreign = await dataset(b.sessionId, b.datasetId);

    expect(own).toMatchObject({ status: 403, error: { code: 'forbidden' } });
    expect(missing).toMatchObject({ status: 404, error: { code: 'not_found' } });
    expect(foreign).toEqual(missing);
  });

  it('scopes session lookup and creation to the organization', async () => {
    await expect(
      services.sessions.getSessionForOrg(a.tenant.organizationId, b.sessionId),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      services.sessions.getOrCreateSession(
        a.tenant.organizationId,
        b.caseId,
        a.tenant.users.tier1.id,
      ),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      services.datasets.createDataset(a.tenant.organizationId, {
        sessionId: b.sessionId,
        toolName: 't',
        columns: [],
        rows: [],
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses to append events to another organization session', async () => {
    await expect(
      harness.database.db.transaction((tx) =>
        services.events.appendEvent(tx, {
          organizationId: a.tenant.organizationId,
          sessionId: b.sessionId,
          type: 'probe',
          payload: {},
        }),
      ),
    ).rejects.toMatchObject({ code: 'not_found' });

    const [row] = await harness.database.db
      .select({ lastSeq: sessionsTable.lastSeq })
      .from(sessionsTable)
      .where(eq(sessionsTable.id, b.sessionId));
    expect(row?.lastSeq).toBe(0);
  });

  it('reads settings per organization and applies defaults when missing', async () => {
    expect(await services.organizations.getSettings(a.tenant.organizationId)).toEqual({
      ...DEFAULT_ORGANIZATION_SETTINGS,
      runMaxSteps: 3,
    });
    expect(await services.organizations.getSettings(b.tenant.organizationId)).toEqual(
      DEFAULT_ORGANIZATION_SETTINGS,
    );
  });
});
