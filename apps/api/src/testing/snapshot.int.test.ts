import { createFakeRunner } from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import { SCHEMA_VERSION, newId } from '@caselens/contracts';
import { events } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createAgentBed, waitFor, type AgentBed } from './agent-support';
import { question, serve, withoutRequestId, type Api } from './api-support';
import { createTenant, type Tenant } from './integration';

const replacement = {
  schemaVersion: SCHEMA_VERSION,
  catalogVersion: catalog.version,
  surfaceId: 'case-view',
  rev: 0,
  root: 'title',
  elements: { title: { id: 'title', type: 'Heading', props: { text: 'Published meanwhile' } } },
  state: {},
};

describe('GET /sessions/:id/snapshot', () => {
  let bed: AgentBed;
  let foreign: Tenant;
  let happy: Api;

  const run = async (api: Api, sessionId: string) => {
    const handle = await api.runtime.runs.startRun(bed.principal('tier2'), {
      sessionId,
      ...question(),
      requestId: 'req-snapshot',
    });
    await handle.done;
    return handle.run.id;
  };

  beforeAll(async () => {
    bed = await createAgentBed();
    foreign = await createTenant(bed.harness);
    happy = await serve(bed, createFakeRunner());
  });

  afterAll(async () => {
    await happy.close();
    await bed.close();
  });

  it('is empty before the first run', async () => {
    const { caseId, sessionId } = await bed.newCase('HG-1001');

    const snapshot = await happy.snapshot(sessionId, await happy.cookie('tier2'));

    expect(snapshot).toEqual({
      seq: 0,
      session: { id: sessionId, caseId, status: 'active', lastSeq: 0 },
      surface: null,
      surfaceOrigin: null,
      messages: [],
      run: null,
      activity: [],
    });
  });

  it('returns the surface, messages, current run and its activity as of seq', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    await run(happy, sessionId);
    const runId = await run(happy, sessionId);
    const stored = await bed.eventsOf(sessionId);

    const snapshot = await happy.snapshot(sessionId, await happy.cookie('tier2'));

    expect(snapshot.seq).toBe(stored.at(-1)?.seq);
    expect(snapshot.surface).toEqual((await bed.rowsOf(runId, sessionId)).surface?.document);
    expect(snapshot.messages.map((message) => message.role)).toEqual([
      'user',
      'agent',
      'user',
      'agent',
    ]);
    expect(snapshot.run).toMatchObject({ id: runId, status: 'awaiting_user' });
    expect(snapshot.activity.map((entry) => entry.seq)).toEqual(
      stored
        .filter((event) => event.runId === runId && !event.type.startsWith('surface.'))
        .map((event) => event.seq),
    );
    expect(snapshot.activity.at(-1)?.event.type).toBe('run.finished');
  });

  it('prefers the active run over a newer finished one', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const doomed = await serve(bed, createFakeRunner({ scenario: 'stall' }));
    const first = await doomed.runtime.runs.startRun(bed.principal('tier2'), {
      sessionId,
      ...question(),
      requestId: 'r',
    });
    await doomed.close();
    const newer = await run(happy, sessionId);
    const stalled = await serve(bed, createFakeRunner({ scenario: 'stall' }));
    await stalled.runtime.runs.retryRun(bed.principal('tier2'), first.run.id, 'r');
    await waitFor(async () => (await bed.eventsOf(sessionId)).at(-1)?.runId === first.run.id);
    // A late event of the finished run, so that the newest event no longer names the active one.
    await bed.harness.database.db.transaction((tx) =>
      stalled.runtime.events.appendServerEvent(tx, {
        organizationId: bed.tenant.organizationId,
        sessionId,
        runId: newer,
        type: 'text.delta',
        payload: { runId: newer, text: 'late' },
      }),
    );

    const snapshot = await stalled.snapshot(sessionId, await stalled.cookie('tier2'));

    expect(snapshot.run).toMatchObject({ id: first.run.id, status: 'gathering' });
    await stalled.close();
  });

  it('shows nothing that was committed after the read began', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    await run(happy, sessionId);
    const cookie = await happy.cookie('tier2');
    const before = await happy.snapshot(sessionId, cookie);
    const read = happy.runtime.surfaces.getCurrent.bind(happy.runtime.surfaces);
    const spy = vi
      .spyOn(happy.runtime.surfaces, 'getCurrent')
      .mockImplementationOnce(async (organizationId, id, executor) => {
        const published = await happy.runtime.surfaces.publishSurface(
          { organizationId, sessionId: id },
          replacement,
          'agent',
        );
        expect(published.ok).toBe(true);
        return read(organizationId, id, executor);
      });

    const during = await happy.snapshot(sessionId, cookie);
    spy.mockRestore();
    const after = await happy.snapshot(sessionId, cookie);

    expect(during).toEqual(before);
    expect(after.seq).toBe(before.seq + 1);
    expect(after.surface?.root).toBe('title');
  });

  it('leaves out a stored event that no longer matches the contract', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const runId = await run(happy, sessionId);
    const cookie = await happy.cookie('tier2');
    const before = await happy.snapshot(sessionId, cookie);
    await bed.harness.database.db.insert(events).values({
      organizationId: bed.tenant.organizationId,
      sessionId,
      seq: before.seq + 1,
      runId,
      type: 'text.delta',
      payload: { runId },
    });

    const snapshot = await happy.snapshot(sessionId, cookie);

    expect(snapshot.activity).toEqual(before.activity);
  });

  it('follows case visibility and never reads across organizations', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    await run(happy, sessionId);
    const url = `/api/v1/sessions/${sessionId}/snapshot`;
    const asForeign = await happy.cookie('manager', foreign);

    const other = await happy.get(url, asForeign);
    const absent = await happy.get(`/api/v1/sessions/${newId('session')}/snapshot`, asForeign);
    const hidden = await happy.get(url, await happy.cookie('tier1'));

    expect(absent.statusCode).toBe(404);
    expect(withoutRequestId(other)).toEqual(withoutRequestId(absent));
    expect(withoutRequestId(hidden)).toEqual(withoutRequestId(absent));
    expect((await happy.get(url, await happy.cookie('admin'))).statusCode).toBe(403);
    expect((await happy.get(url)).statusCode).toBe(401);
    expect((await happy.get('/api/v1/sessions/nope/snapshot', asForeign)).statusCode).toBe(400);
  });
});
