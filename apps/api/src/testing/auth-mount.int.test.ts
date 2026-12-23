import { and, eq, member } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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

const ANSWERED_BEFORE_THE_ALLOWLIST = [
  ['GET', '/account-info'],
  ['GET', '/callback/x'],
  ['POST', '/callback/x'],
  ['POST', '/change-email'],
  ['POST', '/change-password'],
  ['POST', '/delete-user'],
  ['GET', '/delete-user/callback'],
  ['GET', '/error'],
  ['POST', '/get-access-token'],
  ['GET', '/get-session'],
  ['POST', '/get-session'],
  ['POST', '/link-social'],
  ['GET', '/list-accounts'],
  ['GET', '/list-sessions'],
  ['GET', '/ok'],
  ['POST', '/organization/accept-invitation'],
  ['POST', '/organization/cancel-invitation'],
  ['POST', '/organization/check-slug'],
  ['POST', '/organization/create'],
  ['POST', '/organization/delete'],
  ['GET', '/organization/get-active-member'],
  ['GET', '/organization/get-active-member-role'],
  ['GET', '/organization/get-full-organization'],
  ['GET', '/organization/get-invitation'],
  ['GET', '/organization/get-organization'],
  ['POST', '/organization/has-permission'],
  ['POST', '/organization/invite-member'],
  ['POST', '/organization/leave'],
  ['GET', '/organization/list'],
  ['GET', '/organization/list-invitations'],
  ['GET', '/organization/list-members'],
  ['GET', '/organization/list-user-invitations'],
  ['POST', '/organization/reject-invitation'],
  ['POST', '/organization/remove-member'],
  ['POST', '/organization/set-active'],
  ['POST', '/organization/update'],
  ['POST', '/organization/update-member-role'],
  ['POST', '/refresh-token'],
  ['POST', '/request-password-reset'],
  ['POST', '/reset-password'],
  ['GET', '/reset-password/x'],
  ['POST', '/revoke-other-sessions'],
  ['POST', '/revoke-session'],
  ['POST', '/revoke-sessions'],
  ['POST', '/send-verification-email'],
  ['POST', '/sign-in/social'],
  ['POST', '/unlink-account'],
  ['POST', '/update-session'],
  ['POST', '/update-user'],
  ['GET', '/verify-email'],
  ['POST', '/verify-password'],
] as const;

describe('auth mount allowlist', () => {
  let harness: Harness;
  let tenant: Tenant;
  let adminCookie: string;
  let tier1Cookie: string;

  const call = (method: 'GET' | 'POST', path: string, cookie?: string, payload: object = {}) =>
    harness.app.inject({
      method,
      url: `/api/v1/auth${path}`,
      headers: {
        ...browserHeaders(harness, cookie),
        origin: harness.config.auth.appBaseUrl,
        ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
      },
      ...(method === 'POST' ? { payload } : {}),
    });

  const roleOf = async (userId: string) => {
    const [found] = await harness.database.db
      .select({ id: member.id, role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, tenant.organizationId), eq(member.userId, userId)));
    return found ?? null;
  };

  beforeAll(async () => {
    harness = await createHarness();
    tenant = await createTenant(harness);
    adminCookie = await signIn(harness, tenant.users.admin.email);
    tier1Cookie = await signIn(harness, tenant.users.tier1.email);
  });

  afterAll(async () => {
    await harness.close();
  });

  it.each(ANSWERED_BEFORE_THE_ALLOWLIST)('answers %s %s with 404', async (method, path) => {
    const response = await call(method, path, adminCookie);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('keeps an admin from changing a member role', async () => {
    const before = await roleOf(tenant.users.tier2.id);

    for (const path of [
      '/organization/update-member-role',
      '/sign-in/email/../../organization/update-member-role',
    ]) {
      const response = await call('POST', path, adminCookie, {
        memberId: before?.id,
        role: 'owner',
      });
      expect(response.statusCode).toBe(404);
    }

    expect(await roleOf(tenant.users.tier2.id)).toEqual(before);
    const tier2Cookie = await signIn(harness, tenant.users.tier2.email);
    expect((await get(harness, '/api/v1/me', tier2Cookie)).statusCode).toBe(200);
  });

  it('keeps a member from listing members or leaving', async () => {
    expect((await call('GET', '/organization/list-members', tier1Cookie)).statusCode).toBe(404);
    expect(
      (
        await call('POST', '/organization/leave', tier1Cookie, {
          organizationId: tenant.organizationId,
        })
      ).statusCode,
    ).toBe(404);

    expect(await roleOf(tenant.users.tier1.id)).toMatchObject({ role: 'tier1' });
    expect((await get(harness, '/api/v1/me', tier1Cookie)).statusCode).toBe(200);
  });

  it('signs in and signs out through the mount', async () => {
    const signedIn = await call('POST', '/sign-in/email', undefined, {
      email: tenant.users.manager.email,
      password: TEST_PASSWORD,
    });
    expect(signedIn.statusCode).toBe(200);
    const header = signedIn.headers['set-cookie'];
    const cookie = (Array.isArray(header) ? header : [header ?? ''])
      .map((value) => value.split(';')[0])
      .join('; ');
    expect((await get(harness, '/api/v1/me', cookie)).statusCode).toBe(200);

    expect((await call('POST', '/sign-out', cookie)).statusCode).toBe(200);
    expect((await get(harness, '/api/v1/me', cookie)).statusCode).toBe(401);
  });
});
