import { DatasetRowsPage, ListCasesResponse, MeResponse, ROLES } from '@caselens/contracts';
import { and, datasetRows, eq, member, user } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import { captureLogs } from './agent-support';
import { withoutRequestId } from './api-support';
import { createServices } from './fixtures';
import {
  TEST_PASSWORD,
  createHarness,
  createTenant,
  get,
  harnessRateLimits,
  insertCase,
  signIn,
  type Harness,
  type Tenant,
} from './integration';
import { silentEventFeed } from './unit-deps';

describe('auth and platform', () => {
  let harness: Harness;
  let services: ReturnType<typeof createServices>;
  let tenant: Tenant;

  const signInRaw = (email: string, origin: string) =>
    harness.app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in/email',
      headers: { origin, 'content-type': 'application/json' },
      payload: { email, password: TEST_PASSWORD },
    });

  const nameOf = async (userId: string): Promise<string> => {
    const [found] = await harness.database.db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, userId));
    if (!found) throw new Error('the person is missing');
    return found.name;
  };

  beforeAll(async () => {
    harness = await createHarness();
    services = createServices(harness);
    tenant = await createTenant(harness);
  });

  afterAll(async () => {
    await harness.close();
  });

  describe('sign-in', () => {
    it('sets an HttpOnly, SameSite=Lax session cookie', async () => {
      const response = await signInRaw(tenant.users.tier1.email, harness.config.auth.appBaseUrl);
      const header = response.headers['set-cookie'];
      const cookies = Array.isArray(header) ? header : [header ?? ''];
      const session = cookies.find((cookie) => cookie.includes('session_token='));

      expect(response.statusCode).toBe(200);
      expect(session).toBeDefined();
      const attributes = (session ?? '').split(';').map((part) => part.trim().toLowerCase());
      expect(attributes).toContain('httponly');
      expect(attributes).toContain('samesite=lax');
      expect(attributes).toContain('path=/');
    });

    it.each(ROLES)('resolves /me for the %s role', async (role) => {
      const cookie = await signIn(harness, tenant.users[role].email);
      const response = await get(harness, '/api/v1/me', cookie);

      expect(response.statusCode).toBe(200);
      expect(MeResponse.parse(response.json()).principal).toEqual({
        userId: tenant.users[role].id,
        organizationId: tenant.organizationId,
        role,
      });
    });

    it.each(ROLES)('gives the %s role its own name on /me, and nobody else’s', async (role) => {
      const cookie = await signIn(harness, tenant.users[role].email);
      const own = await nameOf(tenant.users[role].id);

      expect(MeResponse.parse((await get(harness, '/api/v1/me', cookie)).json()).name).toBe(own);
    });

    it('cuts a stored name that is longer than the contract carries, and leaves out a blank one', async () => {
      const other = await createTenant(harness);
      const cookie = await signIn(harness, other.users.tier1.email);
      const store = (name: string) =>
        harness.database.db.update(user).set({ name }).where(eq(user.id, other.users.tier1.id));

      await store('x'.repeat(5_000));
      const long = MeResponse.parse((await get(harness, '/api/v1/me', cookie)).json());
      expect(long.name).toBe(`${'x'.repeat(199)}…`);

      await store('  ');
      const blank = await get(harness, '/api/v1/me', cookie);
      expect(blank.statusCode).toBe(200);
      expect(blank.json()).not.toHaveProperty('name');
    });

    it('logs no name, email or password for a sign-in and /me', async () => {
      const logs = captureLogs();
      const app = buildApp({
        logger: createLogger({ log: { level: 'trace' } }, logs.stream),
        database: harness.database,
        auth: harness.auth,
        appBaseUrl: harness.config.auth.appBaseUrl,
        runtime: harness.runtime,
        eventFeed: silentEventFeed,
        shutdownTimeoutMs: 5_000,
        rateLimiter: createRateLimiter({ settings: harnessRateLimits() }),
      });
      try {
        const { id, email } = tenant.users.tier2;
        const send = (password: string) =>
          app.inject({
            method: 'POST',
            url: '/api/v1/auth/sign-in/email',
            headers: { origin: harness.config.auth.appBaseUrl, 'content-type': 'application/json' },
            payload: { email, password },
          });
        expect((await send(`${TEST_PASSWORD}-wrong`)).statusCode).toBe(401);
        const signedIn = await send(TEST_PASSWORD);
        expect(signedIn.statusCode).toBe(200);
        const me = await app.inject({
          method: 'GET',
          url: '/api/v1/me',
          headers: { cookie: signedIn.cookies.map((one) => `${one.name}=${one.value}`).join('; ') },
        });
        const name = await nameOf(id);
        expect(MeResponse.parse(me.json()).name).toBe(name);

        expect(logs.lines.some((line) => JSON.stringify(line).includes('/api/v1/me'))).toBe(true);
        const written = JSON.stringify(logs.lines);
        for (const personal of [name, email, TEST_PASSWORD]) {
          expect(written).not.toContain(personal);
        }
      } finally {
        await app.close();
      }
    });

    it('rejects a mutating auth request from an untrusted origin', async () => {
      const response = await signInRaw(tenant.users.tier1.email, 'http://evil.example');

      expect(response.statusCode).toBe(403);
      expect(response.headers['set-cookie']).toBeUndefined();
    });

    it('rejects sign-in without an Origin header', async () => {
      const response = await harness.app.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-in/email',
        payload: { email: tenant.users.tier1.email, password: TEST_PASSWORD },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: 'forbidden', message: 'Origin not allowed' },
      });
      expect(withoutRequestId(response)).toEqual(
        withoutRequestId(await signInRaw(tenant.users.tier1.email, 'http://evil.example')),
      );
      expect(response.headers['set-cookie']).toBeUndefined();
    });

    it('rejects sign-out with a valid cookie and no Origin header', async () => {
      const cookie = await signIn(harness, tenant.users.tier2.email);
      const response = await harness.app.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-out',
        headers: { cookie },
        payload: {},
      });

      expect(response.statusCode).toBe(403);
      expect((await get(harness, '/api/v1/me', cookie)).statusCode).toBe(200);
    });

    it('rejects sign-out with a valid cookie from an untrusted origin', async () => {
      const cookie = await signIn(harness, tenant.users.tier2.email);
      const response = await harness.app.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-out',
        headers: { cookie, origin: 'http://evil.example', 'content-type': 'application/json' },
        payload: {},
      });

      expect(response.statusCode).toBe(403);
      expect((await get(harness, '/api/v1/me', cookie)).statusCode).toBe(200);
    });

    it('keeps public sign-up disabled', async () => {
      const response = await harness.app.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-up/email',
        headers: { origin: harness.config.auth.appBaseUrl, 'content-type': 'application/json' },
        payload: { email: 'stranger@it.example', password: TEST_PASSWORD, name: 'Stranger' },
      });

      expect(response.statusCode).toBe(404);
    });

    it('resolves no principal for a multi-valued membership role', async () => {
      const other = await createTenant(harness);
      await harness.database.db
        .update(member)
        .set({ role: 'tier1,manager' })
        .where(
          and(
            eq(member.organizationId, other.organizationId),
            eq(member.userId, other.users.tier1.id),
          ),
        );
      const cookie = await signIn(harness, other.users.tier1.email);

      expect((await get(harness, '/api/v1/me', cookie)).statusCode).toBe(401);
    });
  });

  describe('paging', () => {
    let cookie: string;
    let sessionId: string;

    beforeAll(async () => {
      cookie = await signIn(harness, tenant.users.manager.email);
      const caseId = await insertCase(harness, tenant.organizationId);
      sessionId = (
        await services.sessions.getOrCreateSession(
          tenant.organizationId,
          caseId,
          tenant.users.manager.id,
        )
      ).id;
    });

    const createDataset = (rows: number) =>
      services.datasets.createDataset(tenant.organizationId, {
        sessionId,
        toolName: 'listOrderItems',
        columns: [{ key: 'sku', label: 'SKU' }],
        rows: Array.from({ length: rows }, (_value, index) => ({ sku: `SKU-${String(index)}` })),
      });

    const page = async (datasetId: string, query: string) => {
      const response = await get(
        harness,
        `/api/v1/sessions/${sessionId}/datasets/${datasetId}${query}`,
        cookie,
      );
      expect(response.statusCode, response.body).toBe(200);
      return DatasetRowsPage.parse(response.json());
    };

    it('stores a preview and pages rows by idx through first, middle and last pages', async () => {
      const dataset = await createDataset(7);
      expect(dataset.rowCount).toBe(7);
      expect(dataset.preview).toHaveLength(7);

      const first = await page(dataset.id, '?limit=3');
      const middle = await page(dataset.id, `?limit=3&cursor=${first.nextCursor ?? ''}`);
      const last = await page(dataset.id, `?limit=3&cursor=${middle.nextCursor ?? ''}`);

      expect(first.items.map((item) => item.idx)).toEqual([0, 1, 2]);
      expect(middle.items.map((item) => item.idx)).toEqual([3, 4, 5]);
      expect(middle.items[0]?.row).toEqual({ sku: 'SKU-3' });
      expect(last.items.map((item) => item.idx)).toEqual([6]);
      expect(last.nextCursor).toBeNull();
      expect(last).toMatchObject({ rowCount: 7, columns: [{ key: 'sku', label: 'SKU' }] });
    });

    it('serves statuses and kinds as words, and keeps the stored values', async () => {
      const row = { status: 'arrived_at_hub', kind: 'arrived_at_hub', note: 'left_as_it_is' };
      const scans = await services.datasets.createDataset(tenant.organizationId, {
        sessionId,
        toolName: 'getShipmentEvents',
        columns: [{ key: 'status', label: 'Status' }],
        rows: [row, { ...row, status: 'held_by_customs' }],
      });

      expect(scans.preview[0]).toEqual(row);
      expect((await page(scans.id, '')).items.map((item) => item.row)).toEqual([
        { ...row, status: 'Arrived at hub' },
        { ...row, status: 'Held by customs' },
      ]);
      const stored = await harness.database.db
        .select({ row: datasetRows.row })
        .from(datasetRows)
        .where(
          and(
            eq(datasetRows.organizationId, tenant.organizationId),
            eq(datasetRows.datasetId, scans.id),
            eq(datasetRows.idx, 0),
          ),
        );
      expect(stored).toEqual([{ row }]);
    });

    it('returns an empty page for an empty dataset', async () => {
      const dataset = await createDataset(0);
      expect(await page(dataset.id, '')).toEqual({
        datasetId: dataset.id,
        columns: [{ key: 'sku', label: 'SKU' }],
        rowCount: 0,
        items: [],
        nextCursor: null,
      });
    });

    it('rejects a tampered cursor with validation_failed', async () => {
      const dataset = await createDataset(2);
      const response = await get(
        harness,
        `/api/v1/sessions/${sessionId}/datasets/${dataset.id}?cursor=not-a-cursor`,
        cookie,
      );

      expect(response.statusCode).toBe(400);
      expect(response.json<{ error: { code: string } }>().error.code).toBe('validation_failed');
    });

    it('pages the case queue without duplicates or gaps', async () => {
      const other = await createTenant(harness);
      const managerCookie = await signIn(harness, other.users.manager.email);
      const created = new Set<string>();
      for (let index = 0; index < 5; index += 1) {
        created.add(await insertCase(harness, other.organizationId));
      }

      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = cursor === null ? '' : `&cursor=${cursor}`;
        const response = await get(harness, `/api/v1/cases?limit=2${query}`, managerCookie);
        const body = ListCasesResponse.parse(response.json());
        seen.push(...body.items.map((item) => item.id));
        cursor = body.nextCursor;
      } while (cursor !== null);

      expect(seen).toHaveLength(5);
      expect(new Set(seen)).toEqual(created);
    });
  });

  describe('readiness', () => {
    it('reports ready against the real database', async () => {
      const response = await get(harness, '/api/v1/readyz');

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ status: 'ready' });
    });

    it('returns 503 with the envelope when the database check fails', async () => {
      const failing = await createHarness({
        database: {
          db: harness.database.db,
          ping: () => Promise.reject(new Error('connection refused')),
        },
      });
      try {
        const response = await get(failing, '/api/v1/readyz');

        expect(response.statusCode).toBe(503);
        expect(response.json<{ error: { code: string } }>().error.code).toBe('service_unavailable');
      } finally {
        await failing.close();
      }
    });
  });
});
