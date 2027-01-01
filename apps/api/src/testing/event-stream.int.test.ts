import { randomUUID } from 'node:crypto';
import { connect, type Socket } from 'node:net';

import { createFakeRunner, type FakeScenario } from '@caselens/agent';
import { newId } from '@caselens/contracts';
import { cases, eq, events, listenOnChannel, runs, sessions, sql } from '@caselens/db';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  EVENT_CHANNEL,
  createDatabaseEventFeed,
  type EventFeed,
  type EventFeedHandlers,
  type EventStreamOptions,
} from '../features/events';
import { createLogger } from '../platform/logging';
import { startServer } from '../server';
import {
  captureLogs,
  createAgentBed,
  waitFor,
  type AgentBed,
  type LogCapture,
} from './agent-support';
import { question, serve, withoutRequestId, type Api } from './api-support';
import { createTenant, signIn, type Tenant } from './integration';
import { openStream, type StreamResponse } from './sse-client';

const silent = createLogger({ log: { level: 'silent' } });

/** A feed the test drives by hand, so that no notification arrives unless the test sends it. */
function manualFeed() {
  let handlers: EventFeedHandlers | undefined;
  const feed: EventFeed = {
    start(given) {
      handlers = given;
      return { ready: Promise.resolve(), downMs: () => 0, close: () => Promise.resolve() };
    },
  };
  return {
    feed,
    notify(sessionId: string, seq: number) {
      handlers?.onAppend({ sessionId, seq });
    },
  };
}

function gate() {
  const reached = Promise.withResolvers<undefined>();
  const released = Promise.withResolvers<undefined>();
  return {
    reached: reached.promise,
    async hold() {
      reached.resolve(undefined);
      await released.promise;
    },
    release() {
      released.resolve(undefined);
    },
  };
}

interface LiveOptions {
  scenario?: FakeScenario;
  feed?: EventFeed;
  stream?: Partial<EventStreamOptions>;
  logs?: LogCapture;
  stepDelayMs?: number;
}

describe('GET /sessions/:id/events', () => {
  let bed: AgentBed;
  let foreign: Tenant;
  const apis: Api[] = [];
  const streams: StreamResponse[] = [];
  const sockets: Socket[] = [];

  const databaseFeed = (applicationName = `it-listener-${randomUUID().slice(0, 8)}`) =>
    createDatabaseEventFeed({
      url: bed.harness.appUrl,
      logger: silent,
      applicationName,
      minDelayMs: 750,
    });

  /** A listening API. Keepalives are far apart by default, so they never hide a missed wake-up. */
  async function live(options: LiveOptions = {}) {
    const api = await serve(
      bed,
      createFakeRunner({
        scenario: options.scenario ?? 'stall',
        ...(options.stepDelayMs === undefined ? {} : { stepDelayMs: options.stepDelayMs }),
      }),
      {
        eventFeed: options.feed ?? databaseFeed(),
        eventStream: { keepaliveMs: 60_000, ...options.stream },
        ...(options.logs ? { logs: options.logs } : {}),
      },
    );
    apis.push(api);
    const origin = await api.listen();
    const open = async (
      sessionId: string,
      request: { cookie?: string; query?: string; lastEventId?: string } = {},
    ) => {
      const cookie = 'cookie' in request ? request.cookie : await api.cookie('tier2');
      const stream = await openStream(
        `${origin}/api/v1/sessions/${sessionId}/events${request.query ?? ''}`,
        { cookie, 'last-event-id': request.lastEventId },
      );
      streams.push(stream);
      return stream;
    };
    return { api, origin, open };
  }

  const startRun = async (api: Api, sessionId: string) =>
    api.runtime.runs.startRun(bed.principal('tier2'), {
      sessionId,
      ...question(),
      requestId: 'req-stream',
    });

  const lastSeq = async (sessionId: string) => (await bed.eventsOf(sessionId)).at(-1)?.seq ?? 0;
  const storedSeqs = async (sessionId: string) =>
    (await bed.eventsOf(sessionId)).map((event) => event.seq);

  /** A run that sits in `gathering` and appends nothing further by itself. */
  async function quietRun(api: Api, base = 'HG-1001') {
    const { sessionId, caseId } = await bed.newCase(base);
    const handle = await startRun(api, sessionId);
    await waitFor(async () => (await lastSeq(sessionId)) === 2);
    return { sessionId, caseId, runId: handle.run.id, handle };
  }

  async function finishedRun(api: Api) {
    const { sessionId } = await bed.newCase('HG-1001');
    await (
      await startRun(api, sessionId)
    ).done;
    return { sessionId, last: await lastSeq(sessionId) };
  }

  const say = (api: Api, sessionId: string, runId: string, text: string) =>
    bed.harness.database.db.transaction((tx) =>
      api.runtime.events.appendServerEvent(tx, {
        organizationId: bed.tenant.organizationId,
        sessionId,
        runId,
        type: 'text.delta',
        payload: { runId, text },
      }),
    );

  const closeLines = (logs: LogCapture) =>
    logs.lines.filter((line) => line.msg === 'event stream closed');

  const idle = (api: Api) => waitFor(() => api.app.eventStreams.stats().streams === 0, 5_000, 5);

  beforeAll(async () => {
    bed = await createAgentBed();
    foreign = await createTenant(bed.harness);
  });

  afterEach(async () => {
    for (const stream of streams.splice(0)) stream.close();
    for (const socket of sockets.splice(0)) socket.destroy();
    await Promise.all(apis.splice(0).map((api) => api.close()));
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await bed.close();
  });

  describe('framing', () => {
    it('sends the stream headers, a retry hint and one validated frame per event, then ends', async () => {
      const { api, open } = await live({ scenario: 'happy' });
      const { sessionId } = await finishedRun(api);
      const stored = await bed.eventsOf(sessionId);

      const stream = await open(sessionId);
      await stream.untilEnd();

      expect(stream.status).toBe(200);
      expect(Object.fromEntries(stream.headers)).toMatchObject({
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
        connection: 'keep-alive',
        'x-request-id': expect.stringMatching(/.+/) as unknown,
      });
      expect(stream.headers.get('content-encoding')).toBeNull();
      expect(stream.frames[0]).toEqual({ retry: '1000' });
      expect(stream.events()).toEqual(
        stored.map((row) => ({ seq: row.seq, event: { type: row.type, payload: row.payload } })),
      );
      expect(stream.frames.slice(1).map((frame) => frame.event)).toEqual(
        stored.map((row) => row.type),
      );
      await idle(api);
    });

    it('follows a running run live and ends once it settles', async () => {
      const { api, open } = await live({ scenario: 'happy', stepDelayMs: 40 });
      const { sessionId } = await bed.newCase('HG-1001');
      const handle = await startRun(api, sessionId);

      const stream = await open(sessionId);
      const atOpen = stream.seqs().length;
      await handle.done;
      await stream.untilEnd();

      expect(stream.seqs()).toEqual(await storedSeqs(sessionId));
      expect(atOpen).toBeLessThan(stream.seqs().length);
      expect(stream.events().at(-1)?.event.type).toBe('run.finished');
    });

    it('delivers the cancellation of the run it follows, then ends', async () => {
      const { api, open } = await live();
      const { sessionId, runId } = await quietRun(api);
      const stream = await open(sessionId);
      await stream.untilSeq(2);

      await api.post(`/api/v1/runs/${runId}/cancel`, await api.cookie('tier2'));
      await stream.untilEnd();

      expect(stream.seqs()).toEqual([1, 2, 3]);
      expect(stream.events().at(-1)?.event.type).toBe('run.cancelled');
    });
  });

  describe('resuming', () => {
    it('replays only what follows ?after', async () => {
      const { api, open } = await live({ scenario: 'happy' });
      const { sessionId, last } = await finishedRun(api);

      const stream = await open(sessionId, { query: `?after=${String(last - 3)}` });
      await stream.untilEnd();

      expect(stream.seqs()).toEqual([last - 2, last - 1, last]);
    });

    it('prefers Last-Event-ID over ?after', async () => {
      const { api, open } = await live({ scenario: 'happy' });
      const { sessionId, last } = await finishedRun(api);

      const later = await open(sessionId, { query: '?after=0', lastEventId: String(last - 1) });
      const earlier = await open(sessionId, {
        query: `?after=${String(last - 1)}`,
        lastEventId: String(last - 2),
      });
      await later.untilEnd();
      await earlier.untilEnd();

      expect(later.seqs()).toEqual([last]);
      expect(earlier.seqs()).toEqual([last - 1, last]);
    });

    it('continues exactly where a dropped connection stopped', async () => {
      const { api, open } = await live();
      const { sessionId, runId } = await quietRun(api);
      const first = await open(sessionId);
      await say(api, sessionId, runId, 'seen');
      await first.untilSeq(3);
      first.close();
      await idle(api);
      await say(api, sessionId, runId, 'missed one');
      await say(api, sessionId, runId, 'missed two');

      const second = await open(sessionId, { lastEventId: String(first.seqs().at(-1)) });
      await second.untilSeq(5);

      expect([...first.seqs(), ...second.seqs()]).toEqual([1, 2, 3, 4, 5]);
    });

    const MALFORMED = ['-1', 'abc', '1.5', '01', '1e3', '2147483648', ''];

    it.each(MALFORMED)('answers 400 to the cursor %j in either place', async (value) => {
      const { api } = await live({ scenario: 'happy' });
      const { sessionId } = await finishedRun(api);
      const cookie = await api.cookie('tier2');
      const url = `/api/v1/sessions/${sessionId}/events`;

      const query = await api.get(`${url}?after=${encodeURIComponent(value)}`, cookie);
      const header = await api.app.inject({
        method: 'GET',
        url: `${url}?after=0`,
        headers: { cookie, 'last-event-id': value },
      });

      expect(query.statusCode).toBe(400);
      expect(query.json()).toMatchObject({
        error: { code: 'validation_failed', issues: [{ path: '/after' }] },
      });
      expect(header.statusCode).toBe(400);
      expect(header.json()).toMatchObject({ error: { issues: [{ path: '/last-event-id' }] } });
    });

    it('rejects a bad ?after even when Last-Event-ID would win, and a repeated one', async () => {
      const { api } = await live({ scenario: 'happy' });
      const { sessionId } = await finishedRun(api);
      const cookie = await api.cookie('tier2');
      const url = `/api/v1/sessions/${sessionId}/events`;

      const both = await api.app.inject({
        method: 'GET',
        url: `${url}?after=-1`,
        headers: { cookie, 'last-event-id': '1' },
      });
      const twice = await api.get(`${url}?after=1&after=2`, cookie);

      expect(both.statusCode).toBe(400);
      expect(twice.statusCode).toBe(400);
    });
  });

  describe('stop signals (204)', () => {
    it('answers 204 when everything was delivered and no run is active', async () => {
      const { api, open } = await live({ scenario: 'happy' });
      const { sessionId, last } = await finishedRun(api);
      const fresh = await bed.newCase('HG-1001');

      for (const [id, request] of [
        [sessionId, { query: `?after=${String(last)}` }],
        [sessionId, { lastEventId: String(last) }],
        [fresh.sessionId, {}],
      ] as const) {
        const response = await open(id, request);
        expect(response.status).toBe(204);
        expect(response.body).toBe('');
      }
    });

    it('answers 204 when the resume point is ahead of the log, even during a run', async () => {
      const { api, open } = await live();
      const { sessionId } = await quietRun(api);

      expect((await open(sessionId, { query: '?after=3' })).status).toBe(204);
    });

    it('answers 204 for a closed session', async () => {
      const { api, open } = await live({ scenario: 'happy' });
      const { sessionId } = await finishedRun(api);
      await bed.harness.database.db
        .update(sessions)
        .set({ status: 'closed' })
        .where(eq(sessions.id, sessionId));

      expect((await open(sessionId)).status).toBe(204);
    });

    it('answers 204 once an interrupted run has been delivered', async () => {
      const { api, open } = await live();
      const doomed = await serve(bed, createFakeRunner({ scenario: 'stall' }));
      const { sessionId } = await quietRun(doomed);
      await doomed.close();

      const replay = await open(sessionId, { query: '?after=2' });
      await replay.untilEnd();

      expect(replay.events().map((entry) => entry.event.type)).toEqual(['run.error']);
      expect((await open(sessionId, { lastEventId: '3' })).status).toBe(204);
      expect(api.app.eventStreams.stats()).toEqual({ streams: 0, users: 0 });
    });

    it('keeps the stream open at the end of the log while a run is active', async () => {
      const { api, open } = await live();
      const { sessionId, runId } = await quietRun(api);

      const stream = await open(sessionId, { query: '?after=2' });
      await say(api, sessionId, runId, 'later');
      await stream.untilSeq(3);

      expect(stream.status).toBe(200);
      expect(stream.isOpen()).toBe(true);
    });
  });

  describe('authorization', () => {
    it('refuses anonymous, admin, hidden, foreign and malformed requests', async () => {
      const { api, open } = await live({ scenario: 'happy' });
      const { sessionId } = await finishedRun(api);
      const asForeign = await api.cookie('manager', foreign);
      const url = (id: string) => `/api/v1/sessions/${id}/events`;

      const other = await api.get(url(sessionId), asForeign);
      const absent = await api.get(url(newId('session')), asForeign);
      const hidden = await api.get(url(sessionId), await api.cookie('tier1'));

      expect(absent.statusCode).toBe(404);
      expect(withoutRequestId(other)).toEqual(withoutRequestId(absent));
      expect(withoutRequestId(hidden)).toEqual(withoutRequestId(absent));
      expect((await api.get(url(sessionId), await api.cookie('admin'))).statusCode).toBe(403);
      expect((await api.get(url(sessionId))).statusCode).toBe(401);
      expect((await api.get(url('nope'), asForeign)).statusCode).toBe(400);
      expect((await open(sessionId, { cookie: asForeign })).body).not.toContain('run.');
    });

    it('never sends an event of another session or organization', async () => {
      const { api, open } = await live();
      const mine = await quietRun(api);
      const other = await quietRun(api);
      const stream = await open(mine.sessionId);
      await stream.untilSeq(2);

      await say(api, other.sessionId, other.runId, 'NOT YOURS');
      await say(api, mine.sessionId, mine.runId, 'yours');
      await stream.untilSeq(3);

      expect(stream.seqs()).toEqual([1, 2, 3]);
      expect(JSON.stringify(stream.frames)).not.toContain('NOT YOURS');
      expect(
        await api.runtime.events.listAfter(foreign.organizationId, mine.sessionId, 0, 100),
      ).toEqual([]);
    });

    it.each([
      [
        'the case is reassigned',
        async (caseId: string) => {
          await bed.harness.database.db
            .update(cases)
            .set({ assigneeUserId: bed.tenant.users.tier2.id })
            .where(eq(cases.id, caseId));
        },
      ],
      [
        'the viewer signs out',
        async (_caseId: string, api: Api, cookie: string) => {
          const response = await api.post(
            '/api/v1/auth/sign-out',
            cookie,
            {},
            {
              origin: bed.harness.config.auth.appBaseUrl,
            },
          );
          expect(response.statusCode).toBe(200);
        },
      ],
    ])('ends an open stream at the next keepalive once %s', async (_name, revoke) => {
      const logs = captureLogs();
      const { api, open } = await live({ stream: { keepaliveMs: 50 }, logs });
      const { sessionId, caseId } = await quietRun(api);
      await bed.harness.database.db
        .update(cases)
        .set({ assigneeUserId: bed.tenant.users.tier1.id })
        .where(eq(cases.id, caseId));
      const { email } = bed.tenant.users.tier1;
      const cookie = await signIn(bed.harness, email);
      const stream = await open(sessionId, { cookie });
      await waitFor(() => stream.comments() > 1, 5_000, 5);

      await revoke(caseId, api, cookie);
      await stream.untilEnd();

      expect(closeLines(logs)).toMatchObject([{ reason: 'access_revoked', sessionId }]);
    });
  });

  describe('replay and tail without loss or repeats', () => {
    it('delivers an event appended while the replay read is in progress', async () => {
      const manual = manualFeed();
      const { api, open } = await live({ feed: manual.feed });
      const { sessionId, runId } = await quietRun(api);
      const held = gate();
      const read = api.runtime.events.listAfter.bind(api.runtime.events);
      vi.spyOn(api.runtime.events, 'listAfter').mockImplementationOnce(async (...args) => {
        const rows = await read(...args);
        await held.hold();
        return rows;
      });

      const stream = await open(sessionId);
      await held.reached;
      const { seq } = await say(api, sessionId, runId, 'during replay');
      manual.notify(sessionId, seq);
      held.release();
      await stream.untilSeq(seq);

      expect(stream.seqs()).toEqual([1, 2, 3]);
    });

    it('delivers an event appended between the state check and going idle', async () => {
      const manual = manualFeed();
      const { api, open } = await live({ feed: manual.feed });
      const { sessionId, runId } = await quietRun(api);
      const held = gate();
      const readState = api.runtime.runs.readStreamState.bind(api.runtime.runs);
      vi.spyOn(api.runtime.runs, 'readStreamState')
        .mockImplementationOnce(readState)
        .mockImplementationOnce(async (...args) => {
          const state = await readState(...args);
          await held.hold();
          return state;
        });

      const stream = await open(sessionId);
      await held.reached;
      const { seq } = await say(api, sessionId, runId, 'after the check');
      manual.notify(sessionId, seq);
      held.release();
      await stream.untilSeq(seq);

      expect(stream.seqs()).toEqual([1, 2, 3]);
    });

    it('does not end before sending the event that settled the run', async () => {
      const manual = manualFeed();
      const { api, open } = await live({ feed: manual.feed });
      const { sessionId, runId } = await quietRun(api);
      const held = gate();
      const read = api.runtime.events.listAfter.bind(api.runtime.events);
      vi.spyOn(api.runtime.events, 'listAfter').mockImplementationOnce(async (...args) => {
        const rows = await read(...args);
        await held.hold();
        return rows;
      });

      const stream = await open(sessionId);
      await held.reached;
      await api.runtime.runs.cancelRun(bed.principal('tier2'), runId, 'req-settle');
      held.release();
      await stream.untilEnd();

      expect(stream.seqs()).toEqual([1, 2, 3]);
    });

    it('sends nothing twice however often it is woken', async () => {
      const manual = manualFeed();
      const { api, open } = await live({ feed: manual.feed });
      const { sessionId, runId } = await quietRun(api);
      const stream = await open(sessionId);

      for (let round = 0; round < 5; round += 1) {
        const { seq } = await say(api, sessionId, runId, `round ${String(round)}`);
        for (let repeat = 0; repeat < 3; repeat += 1) manual.notify(sessionId, seq);
      }
      await stream.untilSeq(7);

      expect(stream.seqs()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it('replays a log longer than one batch in order', async () => {
      const { api, open } = await live({ stream: { batchSize: 3 } });
      const { sessionId, runId } = await quietRun(api);
      for (let n = 0; n < 8; n += 1) await say(api, sessionId, runId, `n${String(n)}`);

      const stream = await open(sessionId);
      await stream.untilSeq(10);

      expect(stream.seqs()).toEqual(await storedSeqs(sessionId));
    });
  });

  describe('notifications', () => {
    it('carry only the session id and seq, and only after commit', async () => {
      const { api } = await live({ feed: manualFeed().feed });
      const { sessionId, runId } = await quietRun(api);
      const payloads: string[] = [];
      const listener = listenOnChannel({
        url: bed.harness.appUrl,
        channel: EVENT_CHANNEL,
        applicationName: 'it-notice-probe',
        onNotification: (payload) => payloads.push(payload),
        onListening: () => undefined,
        onError: () => undefined,
      });
      await listener.ready;
      const mine = () => payloads.filter((payload) => payload.includes(sessionId));
      let duringTransaction = -1;

      await bed.harness.database.db
        .transaction(async (tx) => {
          await api.runtime.events.appendServerEvent(tx, {
            organizationId: bed.tenant.organizationId,
            sessionId,
            runId,
            type: 'text.delta',
            payload: { runId, text: 'rolled back' },
          });
          duringTransaction = mine().length;
          throw new Error('roll back');
        })
        .catch(() => undefined);
      await say(api, sessionId, runId, 'CONFIDENTIAL');
      await waitFor(() => mine().length > 0, 5_000, 5);
      await listener.close();

      expect(duringTransaction).toBe(0);
      expect(mine().map((payload) => JSON.parse(payload) as unknown)).toEqual([
        { sessionId, seq: 3 },
      ]);
    });

    it('wake every stream again after the listener reconnects', async () => {
      const name = `it-listener-${randomUUID().slice(0, 8)}`;
      const { api, open } = await live({ feed: databaseFeed(name) });
      const { sessionId, runId } = await quietRun(api);
      const stream = await open(sessionId);
      await stream.untilSeq(2);
      const listeners = async () => {
        const { rows } = await bed.harness.database.db.execute<{ count: number }>(
          sql`select count(*)::int as count from pg_stat_activity where application_name = ${name}`,
        );
        return rows[0]?.count ?? 0;
      };

      await bed.harness.database.db.execute(
        sql`select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${name}`,
      );
      await waitFor(async () => (await listeners()) === 0, 5_000, 5);
      const { seq } = await say(api, sessionId, runId, 'while deaf');
      const listenersAtAppend = await listeners();
      await stream.untilSeq(seq);

      expect(listenersAtAppend).toBe(0);
      expect(await listeners()).toBe(1);
      expect(stream.seqs()).toEqual([1, 2, 3]);
    });

    it('count how long the feed is down, from its loss until it listens again', async () => {
      const name = `it-listener-${randomUUID().slice(0, 8)}`;
      const logs = captureLogs();
      const subscription = createDatabaseEventFeed({
        url: bed.harness.appUrl,
        logger: createLogger({ log: { level: 'info' } }, logs.stream),
        applicationName: name,
        minDelayMs: 300,
      }).start({ onAppend: () => undefined, onReset: () => undefined });
      try {
        await subscription.ready;
        expect(subscription.downMs()).toBe(0);

        await bed.harness.database.db.execute(
          sql`select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${name}`,
        );
        await waitFor(() => subscription.downMs() > 50, 5_000, 5);
        await waitFor(() => subscription.downMs() === 0, 5_000, 5);

        expect(logs.lines).toMatchObject([
          { component: 'event-feed', msg: 'listening for new events' },
          {
            component: 'event-feed',
            msg: 'event listener lost, reconnecting',
            errorCode: '57P01',
          },
          { component: 'event-feed', msg: 'listening for new events' },
        ]);
      } finally {
        await subscription.close();
      }
    });

    it('back off exponentially up to a limit while the database is unreachable', async () => {
      const delays: number[] = [];
      const real = globalThis.setTimeout;
      vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
        handler: () => void,
        delay?: number,
      ) => {
        if (delay === 11 || delay === 22 || delay === 44) delays.push(delay);
        return real(handler, delay);
      }) as typeof setTimeout);
      let failures = 0;

      const listener = listenOnChannel({
        url: 'postgres://nobody:nobody-password@127.0.0.1:1/none',
        channel: EVENT_CHANNEL,
        applicationName: 'it-backoff',
        minDelayMs: 11,
        maxDelayMs: 44,
        onNotification: () => undefined,
        onListening: () => undefined,
        onError: () => {
          failures += 1;
        },
      });
      await listener.ready;
      await waitFor(() => delays.length >= 5, 5_000, 5);
      await listener.close();
      const afterClose = failures;
      await new Promise((resolve) => real(resolve, 120));

      expect(delays.slice(0, 5)).toEqual([11, 22, 44, 44, 44]);
      expect(failures).toBe(afterClose);
    });
  });

  describe('resource safety', () => {
    it('writes keepalive comments on a quiet stream', async () => {
      const { api, open } = await live({ stream: { keepaliveMs: 25 } });
      const { sessionId } = await quietRun(api);
      const stream = await open(sessionId);

      await waitFor(() => stream.comments() >= 3, 5_000, 5);

      expect(stream.frames.find((frame) => frame.comment !== undefined)).toEqual({
        comment: 'keepalive',
      });
      expect(stream.isOpen()).toBe(true);
      expect(stream.seqs()).toEqual([1, 2]);
    });

    it('releases the slot and the timer when the viewer disconnects', async () => {
      const logs = captureLogs();
      const { api, open } = await live({ stream: { keepaliveMs: 4_321 }, logs });
      const { sessionId, runId } = await quietRun(api);
      const created = vi.spyOn(globalThis, 'setInterval');
      const cleared = vi.spyOn(globalThis, 'clearInterval');
      const stream = await open(sessionId);
      await stream.untilSeq(2);
      const timers = created.mock.results
        .filter((_result, index) => created.mock.calls[index]?.[1] === 4_321)
        .map((result) => result.value as unknown);
      expect(api.app.eventStreams.stats()).toEqual({ streams: 1, users: 1 });

      stream.close();
      await idle(api);

      expect(api.app.eventStreams.stats()).toEqual({ streams: 0, users: 0 });
      expect(timers).toHaveLength(1);
      expect(cleared.mock.calls.map(([timer]) => timer)).toContain(timers[0]);
      expect(closeLines(logs)).toMatchObject([{ reason: 'client_disconnect', lastSeq: 2 }]);
      const reads = vi.spyOn(api.runtime.events, 'listAfter');
      await say(api, sessionId, runId, 'nobody is listening');
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(reads).not.toHaveBeenCalled();
    });

    it('allows four concurrent streams per user and answers 429 to the fifth', async () => {
      const { api, open } = await live();
      const { sessionId } = await quietRun(api);

      const attempts = await Promise.all(Array.from({ length: 8 }, () => open(sessionId)));
      const accepted = attempts.filter((stream) => stream.status === 200);
      const refused = attempts.filter((stream) => stream.status === 429);

      expect(accepted).toHaveLength(4);
      expect(refused).toHaveLength(4);
      expect(JSON.parse(refused[0]?.body ?? '{}')).toMatchObject({
        error: { code: 'too_many_requests' },
      });
      for (const stream of refused) expect(stream.headers.get('retry-after')).toBe('60');
      const manager = await open(sessionId, { cookie: await api.cookie('manager') });
      expect(manager.status).toBe(200);

      accepted[0]?.close();
      await waitFor(() => api.app.eventStreams.stats().streams === 4, 5_000, 5);
      expect((await open(sessionId)).status).toBe(200);
      expect((await open(sessionId)).status).toBe(429);
    });

    it('takes no slot for a 204 or a refused request', async () => {
      const { api, open } = await live({ scenario: 'happy' });
      const { sessionId, last } = await finishedRun(api);

      for (let n = 0; n < 6; n += 1) {
        expect((await open(sessionId, { query: `?after=${String(last)}` })).status).toBe(204);
        expect((await open(newId('session'))).status).toBe(404);
      }

      expect(api.app.eventStreams.stats()).toEqual({ streams: 0, users: 0 });
    });

    /** A raw client that sends the request and then reads nothing until told to. */
    async function stalledViewer(origin: string, api: Api, sessionId: string) {
      const { port, hostname } = new URL(origin);
      const socket = connect(Number(port), hostname);
      sockets.push(socket);
      socket.pause();
      socket.on('error', () => undefined);
      socket.write(
        `GET /api/v1/sessions/${sessionId}/events HTTP/1.1\r\nHost: ${hostname}\r\n` +
          `Cookie: ${await api.cookie('tier2')}\r\n\r\n`,
      );
      return socket;
    }

    const BULK_EVENTS = 300;

    async function bulkySession(api: Api) {
      const run = await quietRun(api);
      const text = 'x'.repeat(64 * 1024);
      for (let n = 0; n < BULK_EVENTS; n += 1) await say(api, run.sessionId, run.runId, text);
      return run;
    }

    it('stops reading the log for a viewer that is not reading, and drops it in the end', async () => {
      const logs = captureLogs();
      const { api, origin } = await live({ stream: { drainTimeoutMs: 600, batchSize: 5 }, logs });
      const { sessionId } = await bulkySession(api);
      const reads = vi.spyOn(api.runtime.events, 'listAfter');

      await stalledViewer(origin, api, sessionId);
      await waitFor(() => closeLines(logs).length === 1, 10_000, 10);

      expect(closeLines(logs)).toMatchObject([{ reason: 'slow_client' }]);
      expect(closeLines(logs)[0]?.lastSeq).toBeLessThan(BULK_EVENTS / 2);
      expect(reads.mock.calls.length * 5).toBeLessThan(BULK_EVENTS / 2);
      await idle(api);
      expect(api.app.eventStreams.stats()).toEqual({ streams: 0, users: 0 });
    });

    it('resumes in order when a slow viewer starts reading again', async () => {
      const { api, origin } = await live({ stream: { drainTimeoutMs: 20_000, batchSize: 5 } });
      const { sessionId, runId } = await bulkySession(api);
      const socket = await stalledViewer(origin, api, sessionId);
      await waitFor(() => api.app.eventStreams.stats().streams === 1, 5_000, 5);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await api.runtime.runs.cancelRun(bed.principal('tier2'), runId, 'req-slow');

      let received = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk: string) => {
        received += chunk;
      });
      socket.resume();
      await waitFor(() => received.includes('event: run.cancelled\n'), 20_000, 20);

      const ids = [...received.matchAll(/^id: (\d+)$/gm)].map((match) => Number(match[1]));
      expect(ids).toEqual(await storedSeqs(sessionId));
    });
  });

  describe('damaged log', () => {
    it('ends the stream at a stored event that fails its contract, and logs no payload', async () => {
      const logs = captureLogs();
      const { api, open } = await live({ logs });
      const { sessionId, runId } = await quietRun(api);
      const { db } = bed.harness.database;
      await db.insert(events).values({
        organizationId: bed.tenant.organizationId,
        sessionId,
        seq: 3,
        runId,
        type: 'text.delta',
        payload: { runId, secret: 'DO-NOT-LOG' },
      });
      await db.update(sessions).set({ lastSeq: 3 }).where(eq(sessions.id, sessionId));

      const stream = await open(sessionId);
      await stream.untilEnd();

      expect(stream.seqs()).toEqual([1, 2]);
      expect(logs.lines).toContainEqual(
        expect.objectContaining({
          msg: 'stored event does not match its contract',
          seq: 3,
          type: 'text.delta',
        }),
      );
      expect(JSON.stringify(logs.lines)).not.toContain('DO-NOT-LOG');
    });

    it('gives up instead of spinning when the log ends before last_seq', async () => {
      const logs = captureLogs();
      const { api, open } = await live({ scenario: 'happy', logs });
      const { sessionId, last } = await finishedRun(api);
      await bed.harness.database.db
        .update(sessions)
        .set({ lastSeq: last + 5 })
        .where(eq(sessions.id, sessionId));

      const stream = await open(sessionId);
      await stream.untilEnd();

      expect(stream.seqs().at(-1)).toBe(last);
      expect(closeLines(logs)).toMatchObject([{ reason: 'unrecoverable' }]);
    });
  });

  describe('observability', () => {
    it('logs one line on open and one on close, without payloads', async () => {
      const logs = captureLogs();
      const { api, open } = await live({ logs });
      const { sessionId, runId } = await quietRun(api);
      const stream = await open(sessionId, { query: '?after=1' });
      await say(api, sessionId, runId, 'PRIVATE-TEXT');
      await stream.untilSeq(3);
      await api.runtime.runs.cancelRun(bed.principal('tier2'), runId, 'req-log');
      await stream.untilEnd();

      const lines = logs.lines.filter((line) => String(line.msg).startsWith('event stream'));

      expect(lines).toMatchObject([
        {
          msg: 'event stream opened',
          sessionId,
          runId,
          resumeAfter: 1,
          resumeSource: 'after',
        },
        {
          msg: 'event stream closed',
          sessionId,
          runId,
          resumeAfter: 1,
          lastSeq: 4,
          reason: 'settled',
        },
      ]);
      expect(JSON.stringify(logs.lines)).not.toContain('PRIVATE-TEXT');
    });
  });

  describe('shutdown', () => {
    async function runningServer(api: Api, logs?: LogCapture) {
      const server = await startServer({
        app: api.app,
        config: { http: { host: '127.0.0.1', port: 0 }, shutdownTimeoutMs: 5_000 },
        logger: createLogger({ log: { level: logs ? 'info' : 'silent' } }, logs?.stream),
      });
      return server;
    }

    it('interrupts runs, delivers their last events and closes every stream in time', async () => {
      const logs = captureLogs();
      // No notifications at all: the last event must come from the flush at shutdown.
      const api = await serve(bed, createFakeRunner({ scenario: 'stall' }), {
        eventFeed: manualFeed().feed,
        logs,
      });
      const server = await runningServer(api);
      const { sessionId, runId } = await quietRun(api);
      const stream = await openStream(`${server.address}/api/v1/sessions/${sessionId}/events`, {
        cookie: await api.cookie('tier2'),
      });
      streams.push(stream);
      await stream.untilSeq(2);

      const startedAt = performance.now();
      const exitCode = await server.shutdown('test');
      const elapsed = performance.now() - startedAt;
      await stream.untilEnd();

      expect(exitCode).toBe(0);
      expect(elapsed).toBeLessThan(2_000);
      expect(stream.events().at(-1)?.event).toMatchObject({
        type: 'run.error',
        payload: { runId, code: 'interrupted' },
      });
      expect((await bed.rowsOf(runId, sessionId)).run?.status).toBe('interrupted');
      expect(api.app.eventStreams.stats()).toEqual({ streams: 0, users: 0 });
      expect(closeLines(logs)).toMatchObject([{ reason: 'shutdown', lastSeq: 3 }]);
      await expect(fetch(`${server.address}/api/v1/healthz`)).rejects.toThrow();
    });

    it('refuses a stream whose request was still being checked when shutdown began', async () => {
      const api = await serve(bed, createFakeRunner({ scenario: 'stall' }), {
        eventFeed: manualFeed().feed,
      });
      const server = await runningServer(api);
      const { sessionId } = await quietRun(api);
      const cookie = await api.cookie('tier2');
      const held = gate();
      const readState = api.runtime.runs.readStreamState.bind(api.runtime.runs);
      vi.spyOn(api.runtime.runs, 'readStreamState').mockImplementationOnce(async (...args) => {
        await held.hold();
        return readState(...args);
      });
      const pending = openStream(`${server.address}/api/v1/sessions/${sessionId}/events`, {
        cookie,
      });
      await held.reached;

      const closing = server.shutdown('test');
      await waitFor(async () => {
        const [row] = await bed.harness.database.db
          .select({ status: runs.status })
          .from(runs)
          .where(eq(runs.sessionId, sessionId));
        return row?.status === 'interrupted';
      });
      held.release();
      const response = await pending;
      streams.push(response);

      expect(response.status).toBe(503);
      expect(response.headers.get('connection')).toBe('close');
      expect(await closing).toBe(0);
      expect(api.app.eventStreams.stats()).toEqual({ streams: 0, users: 0 });
    });

    it('does not wait for a viewer that stopped reading', async () => {
      const api = await serve(bed, createFakeRunner({ scenario: 'stall' }), {
        eventFeed: manualFeed().feed,
        eventStream: { drainTimeoutMs: 60_000 },
        shutdownTimeoutMs: 3_000,
      });
      const server = await runningServer(api);
      const { sessionId, runId } = await quietRun(api);
      const text = 'x'.repeat(64 * 1024);
      for (let n = 0; n < 300; n += 1) await say(api, sessionId, runId, text);
      const { port, hostname } = new URL(server.address);
      const socket = connect(Number(port), hostname);
      sockets.push(socket);
      socket.pause();
      socket.on('error', () => undefined);
      socket.write(
        `GET /api/v1/sessions/${sessionId}/events HTTP/1.1\r\nHost: ${hostname}\r\n` +
          `Cookie: ${await api.cookie('tier2')}\r\n\r\n`,
      );
      await waitFor(() => api.app.eventStreams.stats().streams === 1, 5_000, 5);
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(await server.shutdown('test')).toBe(0);
      expect(api.app.eventStreams.stats()).toEqual({ streams: 0, users: 0 });
    });
  });
});
