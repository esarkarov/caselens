import { randomInt, randomUUID } from 'node:crypto';

import { createFakeRunner } from '@caselens/agent';
import { createDatabase, sql, type DatabaseHandle } from '@caselens/db';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { API_PREFIX } from '../platform/http';
import { actionBody, draftCard, formCard, interactionBody, offerSession } from './action-support';
import {
  captureLogs,
  createAgentBed,
  waitFor,
  type AgentBed,
  type LogCapture,
} from './agent-support';
import { question, serve, type Api } from './api-support';

const SENTENCE = `My card ending ${String(randomInt(1000, 9999))} was charged twice, call me back`;
const CONSTRAINT = 'planted_customer_text_ck';
const SAFE = /^[\w ,.-]+$/;

type Line = Record<string, unknown>;

/**
 * A real PostgreSQL failure: a trigger refuses a row that holds the planted sentence, or any
 * dataset of one session, and puts the sentence in its message, `detail` and `hint`. It touches
 * no other suite's rows, because none holds the sentence or that session.
 */
const plantFailure = async (admin: DatabaseHandle, name: string, datasetSessionId: string) => {
  if (![SENTENCE, name, datasetSessionId].every((value) => SAFE.test(value))) {
    throw new Error('unexpected characters in a planted SQL literal');
  }
  await admin.db.execute(
    sql.raw(`create function ${name}() returns trigger language plpgsql as $fn$
      begin
        if strpos(new::text, '${SENTENCE}') > 0
          or (tg_table_name = 'datasets' and new.session_id = '${datasetSessionId}') then
          raise exception 'planted failure: %', '${SENTENCE}' using
            errcode = '23514',
            detail = 'Failing row contains ' || new::text || ' ${SENTENCE}',
            hint = '${SENTENCE}',
            table = tg_table_name,
            constraint = '${CONSTRAINT}';
        end if;
        return new;
      end
    $fn$`),
  );
  for (const table of ['messages', 'actions', 'datasets']) {
    await admin.db.execute(
      sql.raw(
        `create trigger ${name} before insert on ${table} for each row execute function ${name}()`,
      ),
    );
  }
};

const removeFailure = async (admin: DatabaseHandle, name: string) => {
  for (const table of ['messages', 'actions', 'datasets']) {
    await admin.db.execute(sql.raw(`drop trigger if exists ${name} on ${table}`));
  }
  await admin.db.execute(sql.raw(`drop function if exists ${name}()`));
};

describe('failure logs carry no customer text (ADR 0014, D6)', () => {
  let bed: AgentBed;
  let api: Api;
  let admin: DatabaseHandle;
  let logs: LogCapture;
  let datasetSessionId: string;
  const name = `caselens_it_failure_${randomUUID().replaceAll('-', '')}`;

  const expectSafeFailure = (response: LightMyRequestResponse, table: string) => {
    expect(response.statusCode, response.body).toBe(500);
    const { error } = response.json<{ error: { requestId: string } }>();
    expect(error).toEqual({
      code: 'internal_error',
      message: 'Internal server error',
      requestId: error.requestId,
    });
    const line = logs.lines.find(
      (entry: Line) => entry.msg === 'request failed' && entry.requestId === error.requestId,
    );
    expect(line).toMatchObject({
      level: 50,
      requestId: error.requestId,
      errorCode: '23514',
      constraint: CONSTRAINT,
      table,
    });
    expect(line?.stack).toEqual(expect.stringMatching(/^at /));
    expect(JSON.stringify(logs.lines)).not.toContain(SENTENCE);
  };

  beforeAll(async () => {
    bed = await createAgentBed();
    logs = captureLogs();
    api = await serve(bed, createFakeRunner(), { logs });
    admin = createDatabase(bed.harness.adminUrl, { maxConnections: 1 });
    datasetSessionId = (await bed.newCase('HG-1001')).sessionId;
    await plantFailure(admin, name, datasetSessionId);
  });

  afterAll(async () => {
    await removeFailure(admin, name);
    await admin.close();
    await api.close();
    await bed.close();
  });

  it('logs a failed message insert by request id and code, without the message', async () => {
    const { sessionId } = await bed.newCase('HG-1001');

    const response = await api.post(
      `${API_PREFIX}/sessions/${sessionId}/messages`,
      await api.cookie('tier2'),
      question(SENTENCE),
    );

    expectSafeFailure(response, 'messages');
  });

  it('logs a failed interaction insert without the submitted value', async () => {
    const { sessionId, rev } = await offerSession(bed, api, 'HG-1001', { form: formCard() });

    const response = await api.post(
      `${API_PREFIX}/sessions/${sessionId}/interactions`,
      await api.cookie('tier2'),
      interactionBody('form', 'submit', { note: SENTENCE }, rev),
    );

    expectSafeFailure(response, 'messages');
  });

  it('logs a failed action insert without its arguments', async () => {
    const card = draftCard('note', 'addNote', SENTENCE);
    const { sessionId, rev } = await offerSession(bed, api, 'HG-1001', { note: card });

    const response = await api.post(
      `${API_PREFIX}/sessions/${sessionId}/actions`,
      await api.cookie('tier2'),
      actionBody('note', card, rev),
    );

    expectSafeFailure(response, 'actions');
  });

  it('logs a database failure inside a run, outside any request, without the error text', async () => {
    const started = await api.post(
      `${API_PREFIX}/sessions/${datasetSessionId}/messages`,
      await api.cookie('tier2'),
      question(),
    );
    expect(started.statusCode, started.body).toBe(202);
    const runId = started.json<{ run: { id: string } }>().run.id;

    await waitFor(() =>
      logs.lines.some((entry: Line) => entry.runId === runId && entry.table === 'datasets'),
    );

    const failure = logs.lines.find(
      (entry: Line) => entry.runId === runId && entry.table === 'datasets',
    );
    expect(failure).toMatchObject({
      msg: 'tool execution failed',
      errorCode: '23514',
      constraint: CONSTRAINT,
    });
    expect(JSON.stringify(logs.lines)).not.toContain(SENTENCE);
  });
});
