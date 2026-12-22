import { createFakeRunner } from '@caselens/agent';
import {
  CaseSessionResponse,
  RunResponse,
  StartRunResponse,
  newId,
  type Role,
} from '@caselens/contracts';
import { cases, eq } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAgentBed, waitFor, type AgentBed } from './agent-support';
import { question, serve, withoutRequestId, type Api } from './api-support';
import { createTenant, type Tenant } from './integration';

describe('session, run and message routes', () => {
  let bed: AgentBed;
  let foreign: Tenant;
  let happy: Api;
  let stalled: Api;

  const settled = (api: Api, sessionId: string) =>
    waitFor(async () => {
      const state = await api.runtime.runs.readStreamState(bed.tenant.organizationId, sessionId);
      return state?.activeRunId === null;
    });

  const assignTo = async (caseId: string, role: Role) => {
    await bed.harness.database.db
      .update(cases)
      .set({ assigneeUserId: bed.tenant.users[role].id })
      .where(eq(cases.id, caseId));
  };

  const start = (api: Api, sessionId: string, cookie?: string, body: unknown = question()) =>
    api.post(`/api/v1/sessions/${sessionId}/messages`, cookie, body);

  const startedRun = async (api: Api, sessionId: string, cookie: string) =>
    StartRunResponse.parse((await start(api, sessionId, cookie)).json()).run;

  beforeAll(async () => {
    bed = await createAgentBed();
    foreign = await createTenant(bed.harness);
    happy = await serve(bed, createFakeRunner());
    stalled = await serve(bed, createFakeRunner({ scenario: 'stall' }));
  });

  afterAll(async () => {
    await happy.close();
    await stalled.close();
    await bed.close();
  });

  describe('POST /cases/:caseId/session', () => {
    it('creates the session once and returns it afterwards', async () => {
      const { caseId, sessionId } = await bed.newCase('HG-1001');
      const cookie = await happy.cookie('tier2');

      const first = await happy.post(`/api/v1/cases/${caseId}/session`, cookie);
      const second = await happy.post(`/api/v1/cases/${caseId}/session`, cookie);

      expect(first.statusCode).toBe(200);
      expect(CaseSessionResponse.parse(first.json()).session).toEqual({
        id: sessionId,
        caseId,
        status: 'active',
        lastSeq: 0,
      });
      expect(second.json()).toEqual(first.json());
    });

    it('follows case visibility and hides other organizations', async () => {
      const { caseId } = await bed.newCase('HG-1001');
      const url = `/api/v1/cases/${caseId}/session`;

      expect((await happy.post(url)).statusCode).toBe(401);
      expect((await happy.post(url, await happy.cookie('admin'))).statusCode).toBe(403);
      expect((await happy.post(url, await happy.cookie('tier1'))).statusCode).toBe(404);
      expect((await happy.post(url, await happy.cookie('manager', foreign))).statusCode).toBe(404);
      await assignTo(caseId, 'tier1');
      expect((await happy.post(url, await happy.cookie('tier1'))).statusCode).toBe(200);
      expect(
        (await happy.post('/api/v1/cases/nope/session', await happy.cookie('tier2'))).statusCode,
      ).toBe(400);
    });
  });

  describe('POST /sessions/:id/messages', () => {
    it('answers 202 with the new run and 200 with the same run for a repeated client id', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const cookie = await happy.cookie('tier2');
      const body = question();

      const first = await start(happy, sessionId, cookie, body);
      await settled(happy, sessionId);
      const second = await start(happy, sessionId, cookie, body);

      expect(first.statusCode).toBe(202);
      const created = StartRunResponse.parse(first.json());
      expect(created).toMatchObject({ duplicate: false, run: { sessionId, status: 'queued' } });
      expect(Object.keys(first.json<{ run: object }>().run)).not.toContain('budgets');
      expect(second.statusCode).toBe(200);
      expect(StartRunResponse.parse(second.json())).toMatchObject({
        duplicate: true,
        messageId: created.messageId,
        run: { id: created.run.id, status: 'awaiting_user' },
      });
      const events = await bed.eventsOf(sessionId);
      expect(events.filter((event) => event.type === 'run.started')).toHaveLength(1);
    });

    it('answers 409 while a run is active', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const cookie = await stalled.cookie('tier2');
      const run = await startedRun(stalled, sessionId, cookie);

      const second = await start(stalled, sessionId, cookie);

      expect(second.statusCode).toBe(409);
      expect(second.json()).toMatchObject({ error: { code: 'conflict' } });
      await stalled.post(`/api/v1/runs/${run.id}/cancel`, cookie);
    });

    it('rejects an invalid body', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const cookie = await happy.cookie('tier2');
      const bodies: unknown[] = [
        {},
        { content: '', clientMsgId: question().clientMsgId },
        { content: 'why', clientMsgId: 'not-a-uuid' },
        { ...question(), organizationId: foreign.organizationId },
        { ...question(), content: 'x'.repeat(4001) },
      ];

      for (const body of bodies) {
        const response = await start(happy, sessionId, cookie, body);
        expect(response.statusCode, JSON.stringify(body).slice(0, 80)).toBe(400);
      }
      expect((await happy.post(`/api/v1/sessions/${sessionId}/messages`, cookie)).statusCode).toBe(
        400,
      );
      expect(await bed.eventsOf(sessionId)).toHaveLength(0);
    });

    it('treats foreign, hidden and missing sessions alike', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const asForeign = await happy.cookie('manager', foreign);

      const hidden = await start(happy, sessionId, await happy.cookie('tier1'));
      const other = await start(happy, sessionId, asForeign);
      const absent = await start(happy, newId('session'), asForeign);

      expect(absent.statusCode).toBe(404);
      expect(withoutRequestId(other)).toEqual(withoutRequestId(absent));
      expect(withoutRequestId(hidden)).toEqual(withoutRequestId(absent));
      expect((await start(happy, sessionId, await happy.cookie('admin'))).statusCode).toBe(403);
      expect((await start(happy, sessionId)).statusCode).toBe(401);
      expect(await bed.eventsOf(sessionId)).toHaveLength(0);
    });
  });

  describe('cancel and retry', () => {
    it('cancels an active run once and refuses the second time', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const cookie = await stalled.cookie('tier2');
      const run = await startedRun(stalled, sessionId, cookie);

      const first = await stalled.post(`/api/v1/runs/${run.id}/cancel`, cookie);
      const second = await stalled.post(`/api/v1/runs/${run.id}/cancel`, cookie);

      expect(first.statusCode).toBe(200);
      expect(RunResponse.parse(first.json()).run).toMatchObject({ status: 'cancelled' });
      expect(second.statusCode).toBe(409);
      expect((await bed.eventsOf(sessionId)).at(-1)?.type).toBe('run.cancelled');
    });

    it('retries an interrupted run with 202 and refuses any other run', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const cookie = await happy.cookie('tier2');
      const doomed = await serve(bed, createFakeRunner({ scenario: 'stall' }));
      const run = await startedRun(doomed, sessionId, cookie);
      await doomed.close();

      const retried = await happy.post(`/api/v1/runs/${run.id}/retry`, cookie);
      await settled(happy, sessionId);
      const again = await happy.post(`/api/v1/runs/${run.id}/retry`, cookie);

      expect(retried.statusCode).toBe(202);
      expect(RunResponse.parse(retried.json()).run).toMatchObject({
        id: run.id,
        status: 'gathering',
      });
      expect(again.statusCode).toBe(409);
      expect((await bed.eventsOf(sessionId)).at(-1)?.type).toBe('run.finished');
    });

    it.each(['cancel', 'retry'])('hides a run on %s from those who cannot see it', async (verb) => {
      const { sessionId } = await bed.newCase('HG-1001');
      const owner = await stalled.cookie('tier2');
      const run = await startedRun(stalled, sessionId, owner);
      await waitFor(async () => (await bed.rowsOf(run.id, sessionId)).run?.status === 'gathering');
      const url = `/api/v1/runs/${run.id}/${verb}`;
      const asForeign = await stalled.cookie('manager', foreign);

      const hidden = await stalled.post(url, await stalled.cookie('tier1'));
      const other = await stalled.post(url, asForeign);
      const absent = await stalled.post(`/api/v1/runs/${newId('run')}/${verb}`, asForeign);

      expect(absent.statusCode).toBe(404);
      expect(withoutRequestId(other)).toEqual(withoutRequestId(absent));
      expect(withoutRequestId(hidden)).toEqual(withoutRequestId(absent));
      expect((await stalled.post(url, await stalled.cookie('admin'))).statusCode).toBe(403);
      expect((await stalled.post(url)).statusCode).toBe(401);
      expect((await stalled.post(`/api/v1/runs/nope/${verb}`, owner)).statusCode).toBe(400);
      expect((await bed.rowsOf(run.id, sessionId)).run?.status).toBe('gathering');
      await stalled.post(`/api/v1/runs/${run.id}/cancel`, owner);
    });
  });

  describe('origin check on mutating routes', () => {
    const targets = (caseId: string, sessionId: string) => [
      { url: `/api/v1/cases/${caseId}/session`, body: undefined },
      { url: `/api/v1/sessions/${sessionId}/messages`, body: question() },
      { url: `/api/v1/runs/${newId('run')}/cancel`, body: undefined },
      { url: `/api/v1/runs/${newId('run')}/retry`, body: undefined },
    ];

    it.each(['http://evil.example', 'null', 'http://127.0.0.1:3001', 'https://127.0.0.1:3000'])(
      'answers 403 to the origin %s and changes nothing',
      async (origin) => {
        const { caseId, sessionId } = await bed.newCase('HG-1001');
        const cookie = await happy.cookie('tier2');

        for (const { url, body } of targets(caseId, sessionId)) {
          const response = await happy.post(url, cookie, body, { origin });
          expect(response.statusCode, url).toBe(403);
          expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
        }
        expect(await bed.eventsOf(sessionId)).toHaveLength(0);
      },
    );

    it('answers a request without an Origin header like a foreign one and changes nothing', async () => {
      const { caseId, sessionId } = await bed.newCase('HG-1001');
      const cookie = await happy.cookie('tier2');

      for (const { url, body } of targets(caseId, sessionId)) {
        const foreignOrigin = await happy.post(url, cookie, body, {
          origin: 'http://evil.example',
        });
        const missing = await happy.app.inject({
          method: 'POST',
          url,
          headers: { cookie },
          ...(body ? { payload: body } : {}),
        });

        expect(missing.statusCode, url).toBe(403);
        expect(withoutRequestId(missing), url).toEqual(withoutRequestId(foreignOrigin));
      }
      expect(await bed.eventsOf(sessionId)).toHaveLength(0);
    });

    it('allows the configured origin', async () => {
      const { caseId } = await bed.newCase('HG-1001');
      const url = `/api/v1/cases/${caseId}/session`;

      expect((await happy.post(url, await happy.cookie('tier2'))).statusCode).toBe(200);
    });

    it('leaves reads alone', async () => {
      const response = await happy.app.inject({
        method: 'GET',
        url: '/api/v1/me',
        headers: { cookie: await happy.cookie('tier2'), origin: 'http://evil.example' },
      });

      expect(response.statusCode).toBe(200);
    });
  });
});
