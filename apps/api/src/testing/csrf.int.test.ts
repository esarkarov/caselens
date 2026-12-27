import { randomBytes } from 'node:crypto';

import { createFakeRunner } from '@caselens/agent';
import { ActionResponse, ErrorEnvelope, StartRunResponse, type Role } from '@caselens/contracts';
import { actions, and, approvals, cases, eq, member, messages, runs, sessions } from '@caselens/db';
import type { FastifyInstance, HTTPMethods, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../app';
import { CSRF_HEADER, createAuth } from '../platform/auth';
import { createLogger } from '../platform/logging';
import { createRateLimiter } from '../platform/rate-limit';
import {
  HARBOR,
  actionBody,
  draftCard,
  formCard,
  interactionBody,
  offerSession,
  orderLike,
  publishOffers,
  refundCard,
  scriptedExecutor,
} from './action-support';
import { captureLogs, createAgentBed, type AgentBed } from './agent-support';
import { question, serve, type Api } from './api-support';
import {
  TEST_PASSWORD,
  createTenant,
  get,
  harnessRateLimits,
  insertCase,
  signIn,
  type Tenant,
} from './integration';
import { silentEventFeed } from './unit-deps';

const REFUSAL = 'The request could not be verified. Reload the page and try again.';
const ORDER_REFS = Array.from({ length: 4 }, (_v, index) => `ORD-CSRF-${String(index)}`);
const HTTPS_BASE = 'https://caselens.example';

interface Prepared {
  readonly method: HTTPMethods;
  readonly url: string;
  readonly body?: unknown;
  readonly role: Role;
  readonly tenant?: Tenant;
  /** What the request would change; a refused one leaves it equal. */
  readonly stored: () => Promise<unknown>;
  readonly accepted: number;
}

const randomToken = () =>
  `${randomBytes(32).toString('base64url')}.${randomBytes(32).toString('base64url')}`;

describe('CSRF token on mutating routes', () => {
  let bed: AgentBed;
  let api: Api;
  const executor = scriptedExecutor();
  let nextOrder = 0;

  const db = () => bed.harness.database.db;
  const cookieName = () => bed.harness.auth.csrf.cookieName;
  const tokenOf = (cookie: string) => bed.harness.auth.csrf.cookieOf(cookie);

  /** The cookie string with the token cookie set to `token`, or without it. */
  const withTokenCookie = (cookie: string, token: string | null) =>
    [
      ...cookie.split('; ').filter((pair) => !pair.startsWith(`${cookieName()}=`)),
      ...(token === null ? [] : [`${cookieName()}=${token}`]),
    ].join('; ');

  const send = (
    prepared: Pick<Prepared, 'method' | 'url' | 'body'>,
    cookie: string,
    header: string | null,
    app: FastifyInstance = api.app,
  ): Promise<LightMyRequestResponse> =>
    app.inject({
      method: prepared.method,
      url: prepared.url,
      headers: {
        origin: bed.harness.config.auth.appBaseUrl,
        cookie,
        ...(header === null ? {} : { [CSRF_HEADER]: header }),
        ...(prepared.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(prepared.body === undefined ? {} : { payload: JSON.stringify(prepared.body) }),
    });

  const expectRefused = (response: LightMyRequestResponse, what: string) => {
    expect(response.statusCode, what).toBe(403);
    expect(ErrorEnvelope.parse(response.json()).error, what).toMatchObject({
      code: 'forbidden',
      message: REFUSAL,
      requestId: response.headers['x-request-id'],
    });
  };

  const startedRun = async (sessionId: string, cookie: string, on: Api = api) => {
    const response = await on.post(`/api/v1/sessions/${sessionId}/messages`, cookie, question());
    expect(response.statusCode, response.body).toBe(202);
    return StartRunResponse.parse(response.json()).run;
  };

  const runOf = async (runId: string) => {
    const [row] = await db()
      .select({ status: runs.status, attempt: runs.attempt })
      .from(runs)
      .where(eq(runs.id, runId));
    return row;
  };

  const sessionRows = async (sessionId: string) => ({
    messages: (await db().select().from(messages).where(eq(messages.sessionId, sessionId))).length,
    runs: (await db().select().from(runs).where(eq(runs.sessionId, sessionId))).length,
    actions: (await db().select().from(actions).where(eq(actions.sessionId, sessionId))).length,
  });

  const ROUTES: Record<string, () => Promise<Prepared>> = {
    'POST /cases/:caseId/session': async () => {
      const caseId = await insertCase(bed.harness, bed.tenant.organizationId);
      return {
        method: 'POST',
        url: `/api/v1/cases/${caseId}/session`,
        role: 'tier2',
        accepted: 200,
        stored: async () =>
          (await db().select().from(sessions).where(eq(sessions.caseId, caseId))).length,
      };
    },
    'POST /sessions/:id/messages': async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      return {
        method: 'POST',
        url: `/api/v1/sessions/${sessionId}/messages`,
        body: question(),
        role: 'tier2',
        accepted: 202,
        stored: () => sessionRows(sessionId),
      };
    },
    'POST /runs/:id/cancel': async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const run = await startedRun(sessionId, await api.cookie('tier2'));
      return {
        method: 'POST',
        url: `/api/v1/runs/${run.id}/cancel`,
        role: 'tier2',
        accepted: 200,
        stored: () => runOf(run.id),
      };
    },
    'POST /runs/:id/retry': async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const doomed = await serve(bed, createFakeRunner({ scenario: 'stall' }));
      const run = await startedRun(sessionId, await api.cookie('tier2'), doomed);
      await doomed.close();
      return {
        method: 'POST',
        url: `/api/v1/runs/${run.id}/retry`,
        role: 'tier2',
        accepted: 202,
        stored: () => runOf(run.id),
      };
    },
    'POST /sessions/:id/interactions': async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const rev = await publishOffers(api, bed.tenant.organizationId, sessionId, {
        form: formCard(),
      });
      return {
        method: 'POST',
        url: `/api/v1/sessions/${sessionId}/interactions`,
        body: interactionBody('form', 'submit', { note: 'A late parcel' }, rev),
        role: 'tier2',
        accepted: 202,
        stored: () => sessionRows(sessionId),
      };
    },
    'POST /sessions/:id/actions': async () => {
      const card = draftCard('note', 'addNote', 'Customer called twice.');
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1001', { note: card });
      return {
        method: 'POST',
        url: `/api/v1/sessions/${sessionId}/actions`,
        body: actionBody('note', card, rev),
        role: 'tier2',
        accepted: 200,
        stored: async () => ({ rows: await sessionRows(sessionId), calls: executor.calls.length }),
      };
    },
    'POST /sessions/:id/actions/decline': async () => {
      const card = refundCard(600);
      const { sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });
      return {
        method: 'POST',
        url: `/api/v1/sessions/${sessionId}/actions/decline`,
        body: interactionBody(
          'refund',
          'reject',
          { actionId: 'issueRefund', reason: 'Not covered' },
          rev,
        ),
        role: 'tier2',
        accepted: 200,
        stored: () => sessionRows(sessionId),
      };
    },
    'POST /approvals/:approvalId/decision': async () => {
      const orderRef = ORDER_REFS[nextOrder] ?? '';
      nextOrder += 1;
      const card = refundCard(5_700, orderRef);
      const { caseId, sessionId } = await bed.newCase('HG-1002');
      await db()
        .update(cases)
        .set({ orderRef, assigneeUserId: bed.tenant.users.tier1.id })
        .where(eq(cases.id, caseId));
      const rev = await publishOffers(api, bed.tenant.organizationId, sessionId, { refund: card });
      const requested = await api.post(
        `/api/v1/sessions/${sessionId}/actions`,
        await api.cookie('tier1'),
        actionBody('refund', card, rev),
      );
      expect(requested.statusCode, requested.body).toBe(202);
      const approvalId = ActionResponse.parse(requested.json()).action.approval?.id ?? '';
      return {
        method: 'POST',
        url: `/api/v1/approvals/${approvalId}/decision`,
        body: { decision: 'approve' },
        role: 'tier2',
        accepted: 200,
        stored: async () => ({
          approval: (
            await db()
              .select({ status: approvals.status })
              .from(approvals)
              .where(eq(approvals.id, approvalId))
          )[0],
          calls: executor.calls.length,
        }),
      };
    },
    'PATCH /members/:id': async () => {
      const tenant = await createTenant(bed.harness);
      const [target] = await db()
        .select({ id: member.id })
        .from(member)
        .where(
          and(
            eq(member.organizationId, tenant.organizationId),
            eq(member.userId, tenant.users.tier1.id),
          ),
        );
      return {
        method: 'PATCH',
        url: `/api/v1/members/${target?.id ?? ''}`,
        body: { role: 'tier2' },
        role: 'admin',
        tenant,
        accepted: 200,
        stored: async () =>
          (
            await db()
              .select({ role: member.role })
              .from(member)
              .where(eq(member.id, target?.id ?? ''))
          )[0],
      };
    },
  };

  beforeAll(async () => {
    bed = await createAgentBed();
    api = await serve(bed, createFakeRunner({ scenario: 'stall' }), {
      runtimeOptions: {
        businessData: {
          [bed.slug]: {
            ...HARBOR,
            orders: [...HARBOR.orders, ...ORDER_REFS.map((ref) => orderLike(ref))],
          },
        },
        actionExecutor: executor.port,
      },
    });
  });

  afterAll(async () => {
    await api.close();
    await bed.close();
  });

  describe.each(Object.keys(ROUTES))('%s', (route) => {
    it('refuses a missing, wrong, other-session or other-user token and stores nothing', async () => {
      const prepared = await ROUTES[route]?.();
      if (!prepared) throw new Error(`No route ${route}`);
      const tenant = prepared.tenant ?? bed.tenant;
      const { email } = tenant.users[prepared.role];
      const own = await signIn(bed.harness, email);
      const sameUserOtherSession = tokenOf(await signIn(bed.harness, email)) ?? '';
      const otherRole: Role = prepared.role === 'tier2' ? 'manager' : 'tier2';
      const otherUser = tokenOf(await signIn(bed.harness, tenant.users[otherRole].email)) ?? '';
      const ownToken = tokenOf(own) ?? '';
      const wrong = randomToken();
      const before = await prepared.stored();

      const refusals: [string, string, string | null][] = [
        ['no cookie and no header', withTokenCookie(own, null), null],
        ['a valid cookie and no header', own, null],
        ['a valid header and no cookie', withTokenCookie(own, null), ownToken],
        ['a wrong token in both', withTokenCookie(own, wrong), wrong],
        [
          "another session's token of the same user",
          withTokenCookie(own, sameUserOtherSession),
          sameUserOtherSession,
        ],
        ["another user's token", withTokenCookie(own, otherUser), otherUser],
        ['a valid header with a different cookie', withTokenCookie(own, wrong), ownToken],
        [
          'a valid header with the cookie of another session',
          withTokenCookie(own, sameUserOtherSession),
          ownToken,
        ],
      ];
      for (const [what, cookie, header] of refusals) {
        expectRefused(await send(prepared, cookie, header), what);
      }
      expect(await prepared.stored()).toEqual(before);

      const accepted = await send(prepared, own, ownToken);
      expect(accepted.statusCode, accepted.body).toBe(prepared.accepted);
      expect(await prepared.stored()).not.toEqual(before);
    });
  });

  describe('POST /auth/sign-out', () => {
    const signOut = (cookie: string, header: string | null) =>
      send({ method: 'POST', url: '/api/v1/auth/sign-out', body: {} }, cookie, header);
    const signedIn = async (cookie: string) =>
      (await get(bed.harness, '/api/v1/me', cookie)).statusCode === 200;

    it('needs the token of the session it ends, and then clears the cookie', async () => {
      const { email } = bed.tenant.users.tier2;
      const own = await signIn(bed.harness, email);
      const otherSession = tokenOf(await signIn(bed.harness, email)) ?? '';
      const ownToken = tokenOf(own) ?? '';

      expectRefused(await signOut(own, null), 'no header');
      expectRefused(await signOut(withTokenCookie(own, otherSession), otherSession), 'other');
      expectRefused(await signOut(withTokenCookie(own, randomToken()), ownToken), 'mismatch');
      expect(await signedIn(own)).toBe(true);

      const ended = await signOut(own, ownToken);
      expect(ended.statusCode).toBe(200);
      const setCookie = ([] as string[]).concat(ended.headers['set-cookie'] ?? []);
      expect(setCookie).toContain(`${cookieName()}=; Max-Age=0; Path=/; SameSite=Lax`);
      expect(await signedIn(own)).toBe(false);
    });

    it('lets a request without a session reach Better Auth as before', async () => {
      const response = await signOut('', null);
      expect(response.statusCode).not.toBe(403);
    });
  });

  it('refuses the old token after sign-out and a new sign-in', async () => {
    const { email } = bed.tenant.users.tier2;
    const first = await signIn(bed.harness, email);
    const oldToken = tokenOf(first) ?? '';
    const out = await send(
      { method: 'POST', url: '/api/v1/auth/sign-out', body: {} },
      first,
      oldToken,
    );
    expect(out.statusCode).toBe(200);
    const second = await signIn(bed.harness, email);
    expect(tokenOf(second)).not.toBe(oldToken);

    const { sessionId } = await bed.newCase('HG-1001');
    const target = {
      method: 'POST' as const,
      url: `/api/v1/sessions/${sessionId}/messages`,
      body: question(),
    };
    expectRefused(await send(target, withTokenCookie(second, oldToken), oldToken), 'old token');
    expect((await sessionRows(sessionId)).messages).toBe(0);
    expect((await send(target, second, tokenOf(second))).statusCode).toBe(202);
  });

  it('gives a session from before the token one on GET /me, and only when it lacks a valid one', async () => {
    const { email } = bed.tenant.users.tier2;
    const fromBefore = withTokenCookie(await signIn(bed.harness, email), null);
    const { sessionId } = await bed.newCase('HG-1001');
    const target = {
      method: 'POST' as const,
      url: `/api/v1/sessions/${sessionId}/messages`,
      body: question(),
    };
    expectRefused(await send(target, fromBefore, null), 'before /me');

    const me = await get(bed.harness, '/api/v1/me', fromBefore);
    expect(me.statusCode).toBe(200);
    const issued = String(me.headers['set-cookie']);
    expect(issued).toMatch(
      new RegExp(
        `^${cookieName()}=[A-Za-z0-9_-]{43}\\.[A-Za-z0-9_-]{43}; Max-Age=\\d+; Path=/; SameSite=Lax$`,
      ),
    );
    const token = issued.slice(issued.indexOf('=') + 1, issued.indexOf(';'));
    const now = withTokenCookie(fromBefore, token);

    expect((await get(bed.harness, '/api/v1/me', now)).headers['set-cookie']).toBeUndefined();
    const replaced = await get(
      bed.harness,
      '/api/v1/me',
      withTokenCookie(fromBefore, randomToken()),
    );
    expect(String(replaced.headers['set-cookie'])).toMatch(new RegExp(`^${cookieName()}=`));
    expect((await send(target, now, token)).statusCode).toBe(202);
  });

  it('issues the token with the session at sign-in, ending when the session ends', async () => {
    const response = await bed.harness.app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in/email',
      headers: { origin: bed.harness.config.auth.appBaseUrl, 'content-type': 'application/json' },
      payload: { email: bed.tenant.users.tier2.email, password: TEST_PASSWORD },
    });
    expect(response.statusCode).toBe(200);
    const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
    const session = cookies.find((cookie) => cookie.includes('session_token='));
    const token = cookies.find((cookie) => cookie.startsWith(`${cookieName()}=`));
    expect(token).toMatch(/; Max-Age=\d+; Path=\/; SameSite=Lax$/);
    expect(token).not.toMatch(/HttpOnly|Secure|Domain/i);
    const maxAge = (cookie: string | undefined) => Number(/Max-Age=(\d+)/.exec(cookie ?? '')?.[1]);
    expect(Math.abs(maxAge(token) - maxAge(session))).toBeLessThanOrEqual(2);
  });

  it('checks the token before the limiter, so forged requests leave the budget untouched', async () => {
    const limited = await serve(bed, createFakeRunner({ scenario: 'stall' }), {
      rateLimiter: createRateLimiter({
        settings: harnessRateLimits({ runStartsPerUserMinute: 1 }),
      }),
    });
    try {
      const cookie = await limited.cookie('tier2');
      const { sessionId } = await bed.newCase('HG-1001');
      const target = {
        method: 'POST' as const,
        url: `/api/v1/sessions/${sessionId}/messages`,
        body: question(),
      };
      for (let forged = 0; forged < 3; forged += 1) {
        expectRefused(
          await send(target, withTokenCookie(cookie, null), null, limited.app),
          'forged',
        );
      }
      expect((await send(target, cookie, tokenOf(cookie), limited.app)).statusCode).toBe(202);
      expect((await send(target, cookie, tokenOf(cookie), limited.app)).statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it('answers each stage in order: origin, session, token, limit, body', async () => {
    const limited = await serve(bed, createFakeRunner({ scenario: 'stall' }), {
      rateLimiter: createRateLimiter({
        settings: harnessRateLimits({ interactionsPerUserMinute: 1 }),
      }),
    });
    try {
      const cookie = await limited.cookie('tier2');
      const { sessionId } = await bed.newCase('HG-1001');
      const url = `/api/v1/sessions/${sessionId}/interactions`;
      const inject = (headers: Record<string, string>) =>
        limited.app.inject({
          method: 'POST',
          url,
          headers: { 'content-type': 'application/json', ...headers },
          payload: '{"not json',
        });
      const origin = bed.harness.config.auth.appBaseUrl;
      const token = tokenOf(cookie) ?? '';

      const badOrigin = await inject({
        origin: 'http://evil.example',
        cookie,
        [CSRF_HEADER]: token,
      });
      expect(badOrigin.statusCode).toBe(403);
      expect(ErrorEnvelope.parse(badOrigin.json()).error.message).toBe('Origin not allowed');
      expect((await inject({ origin, [CSRF_HEADER]: token })).statusCode).toBe(401);
      expectRefused(await inject({ origin, cookie }), 'no token');
      expect((await inject({ origin, cookie, [CSRF_HEADER]: token })).statusCode).toBe(400);
      expect((await inject({ origin, cookie, [CSRF_HEADER]: token })).statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it('logs a refusal with its reason and route, and never the token, cookie or header', async () => {
    const logs = captureLogs();
    const logged = await serve(bed, createFakeRunner({ scenario: 'stall' }), { logs });
    try {
      const cookie = await logged.cookie('tier2');
      const token = tokenOf(cookie) ?? '';
      const otherToken = tokenOf(await signIn(bed.harness, bed.tenant.users.manager.email)) ?? '';
      const { sessionId } = await bed.newCase('HG-1001');
      const target = {
        method: 'POST' as const,
        url: `/api/v1/sessions/${sessionId}/messages`,
        body: question(),
      };
      expectRefused(
        await send(target, withTokenCookie(cookie, otherToken), otherToken, logged.app),
        'other',
      );
      expectRefused(
        await send(target, withTokenCookie(cookie, null), token, logged.app),
        'missing',
      );
      expect((await send(target, cookie, token, logged.app)).statusCode).toBe(202);

      const refusals = logs.lines.filter((line) => line.msg === 'csrf token refused a request');
      expect(refusals.map((line) => line.reason)).toEqual(['invalid', 'missing']);
      for (const line of refusals) {
        expect(line).toMatchObject({
          level: 40,
          route: 'POST /api/v1/sessions/:id/messages',
          userId: bed.tenant.users.tier2.id,
          organizationId: bed.tenant.organizationId,
        });
      }
      expect(logs.lines.filter((line) => line.msg === 'request rejected')).toEqual([]);
      const output = JSON.stringify(logs.lines);
      for (const value of [
        token,
        otherToken,
        ...cookie.split('; ').map((pair) => pair.split('=')[1] ?? ''),
      ]) {
        expect(output).not.toContain(value);
      }
    } finally {
      await logged.close();
    }
  });

  describe('with an https base', () => {
    let app: FastifyInstance;

    beforeAll(async () => {
      const auth = createAuth({
        db: bed.harness.database.db,
        secret: bed.harness.config.auth.secret,
        appBaseUrl: HTTPS_BASE,
      });
      app = buildApp({
        logger: createLogger({ log: { level: 'silent' } }),
        database: bed.harness.database,
        auth,
        appBaseUrl: HTTPS_BASE,
        runtime: bed.runtime(createFakeRunner({ scenario: 'stall' })),
        eventFeed: silentEventFeed,
        shutdownTimeoutMs: 5_000,
        rateLimiter: createRateLimiter({ settings: harnessRateLimits() }),
      });
      await app.ready();
    });

    afterAll(async () => {
      await app.close();
    });

    it('sets a Secure __Host- cookie and accepts only that name', async () => {
      const signedIn = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-in/email',
        headers: { origin: HTTPS_BASE, 'content-type': 'application/json' },
        payload: { email: bed.tenant.users.tier2.email, password: TEST_PASSWORD },
      });
      expect(signedIn.statusCode).toBe(200);
      const setCookies = ([] as string[]).concat(signedIn.headers['set-cookie'] ?? []);
      const token = setCookies.find((cookie) => cookie.startsWith('__Host-caselens-csrf='));
      expect(token).toMatch(
        /^__Host-caselens-csrf=[^;]+; Max-Age=\d+; Path=\/; SameSite=Lax; Secure$/,
      );
      const cookie = setCookies.map((value) => value.split(';')[0]).join('; ');
      const value = /__Host-caselens-csrf=([^;]+)/.exec(cookie)?.[1] ?? '';

      const { sessionId } = await bed.newCase('HG-1001');
      const post = (cookies: string) =>
        app.inject({
          method: 'POST',
          url: `/api/v1/sessions/${sessionId}/messages`,
          headers: {
            origin: HTTPS_BASE,
            cookie: cookies,
            [CSRF_HEADER]: value,
            'content-type': 'application/json',
          },
          payload: JSON.stringify(question()),
        });
      const unprefixed = cookie.replace('__Host-caselens-csrf=', 'caselens-csrf=');
      expectRefused(await post(unprefixed), 'unprefixed name');
      expect((await post(cookie)).statusCode).toBe(202);
    });
  });
});
