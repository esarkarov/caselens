import { Surface, newId, type ServerEvent, type SessionSnapshot } from '@caselens/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createSessionSequencer, type EventSourceLike, type SequencerProblem } from './sequencer';
import { createSurfaceStore } from './store';
import { surfaceOf } from './test-utils';

const runId = newId('run');
const sessionId = newId('session');

type Listener = (message: { data?: unknown; lastEventId?: string }) => void;

function fakeSource() {
  const listeners = new Map<string, Set<Listener>>();
  const source: EventSourceLike = {
    readyState: 1,
    addEventListener: (type, listener) => {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
    },
    removeEventListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
    },
    close: () => undefined,
  };
  const raw = (type: string, lastEventId: string, data: unknown) => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener({ lastEventId, data });
  };
  return {
    source,
    raw,
    send: (seq: number, event: ServerEvent) => {
      raw(event.type, String(seq), JSON.stringify(event));
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

const surface = Surface.parse(surfaceOf({ root: { type: 'Text', props: { text: 'Evidence' } } }));

const started: ServerEvent = { type: 'run.started', payload: { runId } };
const phase = (name: 'gathering' | 'analyzing', label: string): ServerEvent => ({
  type: 'run.phase',
  payload: { runId, phase: name, label },
});
const text = (value: string): ServerEvent => ({
  type: 'text.delta',
  payload: { runId, text: value },
});
const toolStarted: ServerEvent = {
  type: 'tool.started',
  payload: { runId, toolCallId: 'call_1', tool: 'getOrder' },
};
const toolFinished = (ok: boolean, summary: string): ServerEvent => ({
  type: 'tool.finished',
  payload: { runId, toolCallId: 'call_1', tool: 'getOrder', ok, summary },
});
const published: ServerEvent = { type: 'surface.snapshot', payload: { rev: 3, surface } };
const patched = (baseRev: number, rev = baseRev + 1): ServerEvent => ({
  type: 'surface.patch',
  payload: {
    rev,
    patch: { surfaceId: 's1', baseRev, ops: [{ op: 'setState', path: '/seen', value: true }] },
  },
});
const interrupted: ServerEvent = {
  type: 'run.error',
  payload: { runId, code: 'interrupted', message: 'The run was interrupted.' },
};
const finished: ServerEvent = { type: 'run.finished', payload: { runId, status: 'awaiting_user' } };
const actionResult: ServerEvent = {
  type: 'action.result',
  payload: {
    actionRecordId: newId('actionRecord'),
    elementId: 'refund',
    actionId: 'issueRefund',
    status: 'executed',
  },
};
const approvalUpdated: ServerEvent = {
  type: 'approval.updated',
  payload: {
    approvalId: newId('approval'),
    actionRecordId: newId('actionRecord'),
    status: 'rejected',
  },
};

function setup() {
  const store = createSurfaceStore();
  const sequencer = createSessionSequencer({ store });
  const fake = fakeSource();
  const problems: SequencerProblem[] = [];
  const seen: string[] = [];
  const detach = sequencer.attach(fake.source, {
    onEvent: (event) => seen.push(event.type),
    onProblem: (problem) => problems.push(problem),
  });
  const play = (...events: ServerEvent[]) => {
    for (const event of events) fake.send(sequencer.get().lastSeq + 1, event);
  };
  return { store, sequencer, fake, problems, seen, detach, play };
}

const snapshotOf = (patch: Partial<SessionSnapshot>): SessionSnapshot => ({
  seq: 0,
  session: { id: sessionId, caseId: newId('case'), status: 'active', lastSeq: 0 },
  surface: null,
  messages: [],
  run: null,
  activity: [],
  ...patch,
});

const runRow = (status: 'gathering' | 'interrupted') => ({
  id: runId,
  sessionId,
  status,
  phase: 'gathering' as const,
  errorCode: status === 'interrupted' ? ('interrupted' as const) : null,
  startedAt: '2026-12-02T10:00:00.000Z',
  finishedAt: null,
});

describe('createSessionSequencer', () => {
  it('applies a run in order: status, phases, tools, text and surface', () => {
    const { sequencer, store, play, problems, seen } = setup();

    play(started, phase('gathering', 'Gathering case facts'), toolStarted);
    expect(sequencer.get().tools).toMatchObject([{ tool: 'getOrder', outcome: 'running' }]);
    play(toolFinished(true, 'Loaded 1 row'), text('Looks late.'), published, patched(3), finished);

    expect(problems).toEqual([]);
    expect(sequencer.get()).toMatchObject({
      lastSeq: 8,
      run: { id: runId, status: 'awaiting_user', phase: 'gathering', errorCode: null },
      phases: [{ seq: 2, label: 'Gathering case facts' }],
      tools: [{ seq: 3, outcome: 'ok', summary: 'Loaded 1 row' }],
      texts: [{ seq: 5, text: 'Looks late.' }],
    });
    expect(store.get()).toMatchObject({ rev: 4, state: { seen: true } });
    expect(seen).toHaveLength(8);
  });

  it('ignores repeats without notifying anyone', () => {
    const { sequencer, fake, play, problems, seen } = setup();
    play(started, text('once'));
    const before = sequencer.get();
    const listener = vi.fn();
    sequencer.subscribe(listener);

    fake.send(2, text('once'));
    fake.send(1, started);

    expect(sequencer.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(seen).toHaveLength(2);
    expect(problems).toEqual([]);
  });

  it('reports a gap once and applies nothing further from that source', () => {
    const { sequencer, fake, play, problems } = setup();
    play(started);

    fake.send(3, text('skipped one'));
    fake.send(2, text('too late'));

    expect(problems).toEqual([{ kind: 'gap', expected: 2, received: 3 }]);
    expect(sequencer.get()).toMatchObject({ lastSeq: 1, texts: [] });
    expect(fake.listenerCount()).toBe(0);
  });

  it.each([
    ['unreadable data', 'text.delta', '2', 'not json', 2],
    ['data that breaks the contract', 'text.delta', '2', JSON.stringify({ type: 'text.delta' }), 2],
    ['data of another type', 'run.phase', '2', JSON.stringify(text('x')), 2],
    ['a missing id', 'text.delta', '', JSON.stringify(text('x')), null],
    ['a fractional id', 'text.delta', '2.5', JSON.stringify(text('x')), null],
  ])('reports %s as an invalid event', (_label, type, id, data, seq) => {
    const { sequencer, fake, play, problems } = setup();
    play(started);

    fake.raw(type, id, data);

    expect(problems).toEqual([{ kind: 'invalid_event', seq }]);
    expect(sequencer.get().lastSeq).toBe(1);
  });

  it.each([
    ['based on another revision', [published, patched(7)]],
    ['that arrives before any surface', [patched(0)]],
    ['that does not lead to the announced revision', [published, patched(3, 9)]],
  ])('reports a patch %s', (_label, events) => {
    const { sequencer, play, problems } = setup();
    play(started, ...events);

    expect(problems).toEqual([{ kind: 'surface', seq: events.length + 1 }]);
    expect(sequencer.get().lastSeq).toBe(events.length);
  });

  it('converges on a snapshot after a revision mismatch', () => {
    const { sequencer, store, play, problems } = setup();
    play(started, published, patched(7));
    expect(problems).toHaveLength(1);

    sequencer.reset(
      snapshotOf({ seq: 3, surface: { ...surface, rev: 8 }, run: runRow('gathering') }),
    );
    const next = fakeSource();
    sequencer.attach(next.source, { onProblem: (problem) => problems.push(problem) });
    next.send(4, patched(8));

    expect(problems).toHaveLength(1);
    expect(sequencer.get().lastSeq).toBe(4);
    expect(store.get()?.rev).toBe(9);
  });

  it('adopts a snapshot: surface, run, history and position', () => {
    const { sequencer, store, fake, seen } = setup();

    sequencer.reset(
      snapshotOf({
        seq: 6,
        surface,
        run: runRow('interrupted'),
        activity: [
          { seq: 1, event: started },
          { seq: 2, event: phase('gathering', 'Gathering case facts') },
          { seq: 3, event: toolStarted },
          { seq: 6, event: interrupted },
        ],
      }),
    );
    fake.send(6, interrupted);

    expect(seen).toEqual([]);
    expect(store.get()?.rev).toBe(3);
    expect(sequencer.get()).toMatchObject({
      lastSeq: 6,
      run: { status: 'interrupted', errorMessage: 'The run was interrupted.' },
      phases: [{ label: 'Gathering case facts' }],
      tools: [{ outcome: 'running' }],
    });
  });

  it('believes the snapshot run row over the history, and clears a session without a run', () => {
    const { sequencer } = setup();
    sequencer.reset(
      snapshotOf({ seq: 2, run: runRow('interrupted'), activity: [{ seq: 1, event: started }] }),
    );
    expect(sequencer.get().run?.status).toBe('interrupted');

    sequencer.reset(snapshotOf({ seq: 4 }));

    expect(sequencer.get()).toEqual({ lastSeq: 4, run: null, phases: [], tools: [], texts: [] });
  });

  it('keeps the history of a retried run and revives it', () => {
    const { sequencer, play } = setup();
    play(started, toolStarted, toolFinished(true, 'first'), interrupted);
    expect(sequencer.get().run?.status).toBe('interrupted');

    play(phase('gathering', 'Gathering case facts'), toolStarted, toolFinished(false, 'second'));

    expect(sequencer.get().run).toMatchObject({ status: 'gathering', errorCode: null });
    expect(sequencer.get().tools.map((tool) => [tool.summary, tool.outcome])).toEqual([
      ['first', 'ok'],
      ['second', 'failed'],
    ]);
  });

  it('starts over when another run begins', () => {
    const { sequencer, play } = setup();
    play(started, text('old'), finished);
    const nextRun = newId('run');

    play({ type: 'run.started', payload: { runId: nextRun } });

    expect(sequencer.get()).toMatchObject({
      lastSeq: 4,
      run: { id: nextRun, status: 'queued' },
      texts: [],
    });
  });

  it.each([
    ['cancelled', { type: 'run.cancelled', payload: { runId } } as const, 'cancelled'],
    [
      'failed',
      { type: 'run.error', payload: { runId, code: 'timeout', message: 'Too long.' } } as const,
      'failed',
    ],
  ])('marks a %s run', (_label, event, status) => {
    const { sequencer, play } = setup();

    play(started, event);

    expect(sequencer.get().run?.status).toBe(status);
  });

  it('applies an action result without touching the run or the surface', () => {
    const { sequencer, store, play, problems, seen } = setup();
    play(started, text('Refund proposed.'), published, finished);
    const before = sequencer.get();

    play(actionResult);

    expect(problems).toEqual([]);
    expect(seen.at(-1)).toBe('action.result');
    expect(sequencer.get()).toEqual({ ...before, lastSeq: 5 });
    expect(store.get()?.rev).toBe(3);
  });

  it('keeps the run of a snapshot whose history holds an action result', () => {
    const { sequencer } = setup();

    sequencer.reset(
      snapshotOf({
        seq: 3,
        run: runRow('gathering'),
        activity: [
          { seq: 1, event: started },
          { seq: 2, event: phase('gathering', 'Gathering case facts') },
          { seq: 3, event: actionResult },
        ],
      }),
    );

    expect(sequencer.get()).toMatchObject({
      lastSeq: 3,
      run: { id: runId, status: 'gathering' },
      phases: [{ seq: 2, label: 'Gathering case facts' }],
    });
  });

  it('applies an approval update without touching the run or the surface', () => {
    const { sequencer, store, play, problems, seen } = setup();
    play(started, text('Refund proposed.'), published, finished);
    const before = sequencer.get();

    play(approvalUpdated);

    expect(problems).toEqual([]);
    expect(seen.at(-1)).toBe('approval.updated');
    expect(sequencer.get()).toEqual({ ...before, lastSeq: 5 });
    expect(store.get()?.rev).toBe(3);
  });

  it('keeps the run of a snapshot whose history holds an approval update', () => {
    const { sequencer } = setup();

    sequencer.reset(
      snapshotOf({
        seq: 3,
        run: runRow('gathering'),
        activity: [
          { seq: 1, event: started },
          { seq: 2, event: phase('gathering', 'Gathering case facts') },
          { seq: 3, event: approvalUpdated },
        ],
      }),
    );

    expect(sequencer.get()).toMatchObject({
      lastSeq: 3,
      run: { id: runId, status: 'gathering' },
      phases: [{ seq: 2, label: 'Gathering case facts' }],
    });
  });

  it('removes its listeners when detached', () => {
    const { sequencer, fake, detach } = setup();
    expect(fake.listenerCount()).toBeGreaterThan(0);

    detach();
    fake.send(1, started);

    expect(fake.listenerCount()).toBe(0);
    expect(sequencer.get().lastSeq).toBe(0);
  });
});
