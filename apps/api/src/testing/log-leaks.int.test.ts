import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';

import {
  createSdkRunner,
  failingModel,
  scriptedModel,
  type AgentRunner,
  type ScriptEntry,
} from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import { ActionResponse, SCHEMA_VERSION } from '@caselens/contracts';
import { cases, createDatabase, eq, sql, type DatabaseHandle } from '@caselens/db';
import type { FixtureBusinessData } from '@caselens/fixtures';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createDatabaseEventFeed } from '../features/events';
import { createAuth } from '../platform/auth';
import { API_PREFIX } from '../platform/http';
import { createLogger } from '../platform/logging';
import {
  HARBOR,
  HG_1002_ORDER,
  SURFACE_ID,
  actionBody,
  draftCard,
  formCard,
  interactionBody,
  refundCard,
  scriptedExecutor,
  type Card,
} from './action-support';
import { captureLogs, createAgentBed, waitFor, type AgentBed } from './agent-support';
import { question, serve, type Api } from './api-support';
import { TEST_PASSWORD } from './integration';
import { openStream } from './sse-client';

const planted = {
  message: `message ${randomUUID()}`,
  interactionValue: `interaction value ${randomUUID()}`,
  actionArguments: `action arguments ${randomUUID()}`,
  replyDraft: `reply draft ${randomUUID()}`,
  rejectReason: `reject reason ${randomUUID()}`,
  declineReason: `decline reason ${randomUUID()}`,
  escalationReason: `escalation reason ${randomUUID()}`,
  toolResult: `tool result ${randomUUID()}`,
  modelText: `model text ${randomUUID()}`,
  modelSurface: `model surface ${randomUUID()}`,
  refusedSurface: `refused surface ${randomUUID()}`,
  modelWarning: `model warning ${randomUUID()}`,
  providerError: `provider error ${randomUUID()}`,
  executorError: `executor error ${randomUUID()}`,
  databaseError: `database error ${randomUUID()}`,
  signInError: `sign-in error ${randomUUID()}`,
  auditFilter: `audit filter ${randomUUID()}`,
  unknownPath: `path-${randomUUID()}`,
  brokenBody: `broken body ${randomUUID()}`,
  wrongPassword: `wrong password ${randomUUID()}`,
  email: `nobody-${randomUUID()}@it.example`,
};

const noteCard = draftCard('note', 'addNote', 'Called the customer.');
const replyCard = draftCard('email', 'sendReply', planted.replyDraft);
const refund = refundCard(5_700);
const escalation: Card = {
  type: 'ApprovalCard',
  props: {
    title: 'Escalate the case',
    rationale: planted.modelSurface,
    action: { actionId: 'escalateCase', args: { reason: planted.escalationReason } },
  },
};

const surfaceOf = (cards: Readonly<Record<string, object>>) => ({
  schemaVersion: SCHEMA_VERSION,
  catalogVersion: catalog.version,
  surfaceId: SURFACE_ID,
  rev: 0,
  root: 'root',
  elements: {
    root: { id: 'root', type: 'Stack', props: {}, children: Object.keys(cards) },
    ...Object.fromEntries(Object.entries(cards).map(([id, card]) => [id, { id, ...card }])),
  },
  state: {},
});

const publish = (cards: Readonly<Record<string, object>>): ScriptEntry => ({
  calls: [{ name: 'publishSurface', input: { surface: surfaceOf(cards) } }],
});

const SCRIPT: ScriptEntry[] = [
  {
    calls: [
      { name: 'getCase', input: {} },
      { name: 'getOrder', input: {} },
      { name: 'getShipmentEvents', input: {} },
    ],
    warnings: [planted.modelWarning],
  },
  { text: planted.modelText },
  { text: planted.modelText },
  publish({ bad: { type: 'Nope', props: { text: planted.refusedSurface } } }),
  publish({
    text: { type: 'Text', props: { text: planted.modelSurface } },
    note: noteCard,
    reply: replyCard,
    escalate: escalation,
    refund,
    form: formCard(),
  }),
];

/** Every way out of the process that is not the logger. */
function captureConsole() {
  const written: string[] = [];
  const keep = (...args: unknown[]) => {
    written.push(
      args.map((arg) => (typeof arg === 'string' ? arg : inspect(arg, { depth: null }))).join(' '),
    );
  };
  const write = (chunk: string | Uint8Array) => {
    keep(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
    return true;
  };
  const spies = [
    vi.spyOn(process.stdout, 'write').mockImplementation(write),
    vi.spyOn(process.stderr, 'write').mockImplementation(write),
    vi.spyOn(process, 'emitWarning').mockImplementation(keep),
    ...(['debug', 'info', 'log', 'warn', 'error', 'trace'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(keep),
    ),
  ];
  return {
    written,
    stop: () => {
      for (const spy of spies) spy.mockRestore();
    },
  };
}

/**
 * A real PostgreSQL failure for a message that holds the planted sentence, and for a new session
 * of one person, which Better Auth writes. It touches no other suite's rows.
 */
async function plantFailures(admin: DatabaseHandle, name: string, userId: string) {
  if (!/^[\w-]+$/.test(userId)) throw new Error('unexpected characters in a user id');
  await admin.db.execute(
    sql.raw(`create function ${name}() returns trigger language plpgsql as $fn$
      begin
        if strpos(new::text, '${planted.databaseError}') > 0 then
          raise exception '${planted.databaseError}' using detail = new::text;
        end if;
        if tg_table_name = 'session' and to_jsonb(new)->>'user_id' = '${userId}' then
          raise exception '${planted.signInError}' using detail = new::text;
        end if;
        return new;
      end
    $fn$`),
  );
  for (const table of ['messages', 'session']) {
    await admin.db.execute(
      sql.raw(
        `create trigger ${name} before insert on "${table}" for each row execute function ${name}()`,
      ),
    );
  }
}

async function removeFailures(admin: DatabaseHandle, name: string) {
  for (const table of ['messages', 'session']) {
    await admin.db.execute(sql.raw(`drop trigger if exists ${name} on "${table}"`));
  }
  await admin.db.execute(sql.raw(`drop function if exists ${name}()`));
}

describe('no output carries case text, model text or a credential (ADR 0014, D6)', () => {
  let bed: AgentBed;
  let api: Api;
  let admin: DatabaseHandle;
  let output: ReturnType<typeof captureConsole>;
  const logs = captureLogs('trace');
  const executor = scriptedExecutor();
  const triggerName = `caselens_it_leak_${randomUUID().replaceAll('-', '')}`;
  const secrets: string[] = [TEST_PASSWORD];
  const lines = (fields: object) =>
    logs.lines.filter((line) =>
      Object.entries(fields).every(([name, value]) => line[name] === value),
    );

  beforeAll(async () => {
    bed = await createAgentBed();
    admin = createDatabase(bed.harness.adminUrl, { maxConnections: 1 });
    const logger = createLogger({ log: { level: logs.level } }, logs.stream);
    const { config, database, appUrl } = bed.harness;
    const models = [scriptedModel(SCRIPT), failingModel(planted.providerError)];
    const runner: AgentRunner = {
      model: 'mock:leaks',
      createSession(input) {
        const model = models.shift();
        if (!model) throw new Error('No model left');
        return createSdkRunner({ model, name: 'mock:leaks', maxRetries: 0 }).createSession(input);
      },
    };
    const businessData: FixtureBusinessData = {
      ...HARBOR,
      shipmentEvents: HARBOR.shipmentEvents.map((event) =>
        event.orderRef === HG_1002_ORDER ? { ...event, note: planted.toolResult } : event,
      ),
    };
    api = await serve(bed, runner, {
      logs,
      auth: createAuth({
        db: database.db,
        secret: config.auth.secret,
        appBaseUrl: config.auth.appBaseUrl,
        logger,
      }),
      eventFeed: createDatabaseEventFeed({
        url: appUrl,
        logger,
        applicationName: `it-listener-${randomUUID().slice(0, 8)}`,
      }),
      runtimeOptions: {
        businessData: { [bed.slug]: businessData },
        actionExecutor: executor.port,
      },
    });
    await plantFailures(admin, triggerName, bed.tenant.users.admin.id);
    output = captureConsole();
  });

  afterAll(async () => {
    output.stop();
    await removeFailures(admin, triggerName);
    await admin.close();
    await api.close();
    await bed.close();
  });

  it('through a run, actions, decisions, refusals, a replay and failures', async () => {
    const ok = (response: LightMyRequestResponse, status: number) => {
      expect(response.statusCode, response.body).toBe(status);
      return response;
    };
    const signInAs = (email: string, password: string) =>
      api.post(`${API_PREFIX}/auth/sign-in/email`, undefined, { email, password });
    ok(await signInAs(planted.email, planted.wrongPassword), 401);
    ok(await signInAs(bed.tenant.users.tier1.email, planted.wrongPassword), 401);
    ok(await signInAs(bed.tenant.users.admin.email, TEST_PASSWORD), 500);
    const signedIn = ok(await signInAs(bed.tenant.users.tier2.email, TEST_PASSWORD), 200);
    secrets.push(...signedIn.cookies.map((cookie) => cookie.value));

    const tier1 = await api.cookie('tier1');
    const tier2 = await api.cookie('tier2');
    const manager = await api.cookie('manager');
    for (const cookie of [tier1, tier2, manager]) {
      secrets.push(...cookie.split('; ').map((pair) => pair.slice(pair.indexOf('=') + 1)));
    }

    const { caseId, sessionId } = await bed.newCase('HG-1002');
    await bed.harness.database.db
      .update(cases)
      .set({ assigneeUserId: bed.tenant.users.tier1.id })
      .where(eq(cases.id, caseId));
    const base = `${API_PREFIX}/sessions/${sessionId}`;
    const revision = async () => (await api.snapshot(sessionId, tier2)).surface?.rev ?? 0;

    const started = ok(await api.post(`${base}/messages`, tier1, question(planted.message)), 202);
    const runId = started.json<{ run: { id: string } }>().run.id;
    const origin = await api.listen();
    const stream = await openStream(`${origin}${base}/events`, { cookie: tier2 });
    await stream.untilEnd(10_000);
    expect(stream.events().at(-1)?.event.type).toBe('run.finished');

    const act = async (id: string, card: Card) =>
      api.post(`${base}/actions`, tier1, actionBody(id, card, await revision()));
    const changedNote = draftCard('note', 'addNote', planted.actionArguments);
    ok(await act('note', changedNote), 400);
    ok(await act('reply', replyCard), 200);
    ok(
      await api.post(
        `${base}/actions/decline`,
        tier2,
        interactionBody(
          'escalate',
          'reject',
          { actionId: 'escalateCase', reason: planted.declineReason },
          await revision(),
        ),
      ),
      200,
    );
    const request = async () =>
      ActionResponse.parse(ok(await act('refund', refund), 202).json()).action.approval?.id ?? '';
    const decide = (approvalId: string, cookie: string, body: object) =>
      api.post(`${API_PREFIX}/approvals/${approvalId}/decision`, cookie, body);
    const first = await request();
    ok(await decide(first, tier1, { decision: 'approve' }), 403);
    ok(await decide(first, tier2, { decision: 'reject', reason: planted.rejectReason }), 200);
    executor.answerWith(() => Promise.reject(new Error(planted.executorError)));
    ok(await decide(await request(), manager, { decision: 'approve' }), 202);

    const answer = interactionBody(
      'form',
      'submit',
      { note: planted.interactionValue },
      await revision(),
    );
    const second = ok(await api.post(`${base}/interactions`, tier2, answer), 202);
    const failedRunId = second.json<{ run: { id: string } }>().run.id;
    await waitFor(() => lines({ runId: failedRunId, msg: 'agent run failed' }).length === 1);
    await waitFor(async () => (await api.snapshot(sessionId, tier2)).run?.status === 'failed');

    ok(await api.post(`${base}/messages`, tier2, question(planted.databaseError)), 500);
    const filter = encodeURIComponent(planted.auditFilter);
    ok(await api.get(`${API_PREFIX}/audit?type=${filter}`, manager), 200);
    ok(await api.get(`${API_PREFIX}/audit?actor=${filter}&limit=x`, manager), 400);
    ok(await api.get(`${base}/log`, tier2), 200);
    ok(await api.get(`${API_PREFIX}/${planted.unknownPath}?q=${filter}`, tier2), 404);
    const broken = await api.app.inject({
      method: 'POST',
      url: `${API_PREFIX}/auth/sign-in/email`,
      headers: {
        origin: bed.harness.config.auth.appBaseUrl,
        'content-type': 'application/json',
      },
      payload: `{"email": ${planted.brokenBody}`,
    });
    ok(broken, 400);
    await waitFor(() => lines({ route: 'GET (no route)', msg: 'request completed' }).length === 1);

    const everything = [JSON.stringify(logs.lines), ...output.written].join('\n');
    for (const [place, sentence] of Object.entries(planted)) {
      const marker = /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(sentence)?.[0] ?? sentence;
      expect(everything.includes(marker), place).toBe(false);
    }
    for (const secret of secrets) expect(everything).not.toContain(decodeURIComponent(secret));
    for (const secret of secrets) expect(everything).not.toContain(secret);
    expect(output.written).toEqual([]);

    const place = { organizationId: bed.tenant.organizationId, sessionId };
    const user = (role: 'tier1' | 'tier2') => bed.tenant.users[role].id;
    expect(
      lines({
        ...place,
        msg: 'request completed',
        requestId: started.headers['x-request-id'],
        userId: user('tier1'),
        route: 'POST /api/v1/sessions/:id/messages',
        status: 202,
      }),
    ).toEqual([expect.objectContaining({ durationMs: expect.any(Number) as number, runId })]);
    const run = { ...place, runId, requestId: started.headers['x-request-id'] };
    expect(lines({ ...run, msg: 'run started' })).toHaveLength(1);
    expect(lines({ ...run, msg: 'surface validation failed' })).toHaveLength(1);
    expect(lines({ ...run, msg: 'the model SDK reported warnings' })).toEqual([
      expect.objectContaining({ warningCodes: ['other'] }),
    ]);
    expect(
      lines({ ...place, runId: failedRunId, requestId: second.headers['x-request-id'] }),
    ).toContainEqual(expect.objectContaining({ msg: 'agent run failed', code: 'provider_error' }));
    expect(lines({ ...place, msg: 'action executor threw', errorName: 'Error' })).toHaveLength(1);
    expect(lines({ ...place, msg: 'request failed', errorCode: 'P0001' })).toHaveLength(1);
    expect(lines({ route: 'POST /api/v1/auth/sign-in/email', msg: 'request failed' })).toHaveLength(
      1,
    );
    const streamed = { ...place, userId: user('tier2'), route: 'GET /api/v1/sessions/:id/events' };
    expect(lines(streamed).filter((line) => Number(line.level) >= 30)).toMatchObject([
      { msg: 'event stream opened' },
      { msg: 'event stream closed', reason: 'settled', durationMs: expect.any(Number) as number },
    ]);
    const unplaced = logs.lines.filter(
      (line) =>
        line.component === undefined &&
        (line.requestId === undefined || (line.route === undefined && line.runId === undefined)),
    );
    expect(unplaced).toEqual([]);
  });

  it('would see a value that reached the log or the console', () => {
    createLogger({ log: { level: 'info' } }, logs.stream).info({ text: planted.message }, 'probe');
    process.emitWarning(new Error(planted.message));

    expect(JSON.stringify(logs.lines)).toContain(planted.message);
    expect(output.written.join('')).toContain(planted.message);
  });
});
