import type { SessionSnapshot } from '@caselens/contracts';
import { createSessionSequencer, createSurfaceStore } from '@caselens/renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeEventSource, events, snapshot } from '../testing/fake-event-source';
import { createSessionStream, type SessionStreamDeps } from './session-stream';

function setup() {
  const sources: FakeEventSource[] = [];
  const server = { current: snapshot(0), failure: null as Error | null, loads: 0 };
  const sequencer = createSessionSequencer({ store: createSurfaceStore() });
  const deps: SessionStreamDeps = {
    sequencer,
    open: (after) => {
      const source = new FakeEventSource(`after=${String(after)}`);
      sources.push(source);
      return source;
    },
    loadSnapshot: () => {
      server.loads += 1;
      return server.failure ? Promise.reject(server.failure) : Promise.resolve(server.current);
    },
    classify: (error) => {
      const { message } = error as Error;
      return message === 'signed_out' || message === 'unavailable' ? message : 'retry';
    },
  };
  const stream = createSessionStream(deps);
  const latest = () => {
    const source = sources.at(-1);
    if (!source) throw new Error('no source was opened');
    return source;
  };
  const urls = () => sources.map((source) => source.url);
  const open = () => sources.filter((source) => source.readyState !== 2);
  const connection = () => stream.getStatus().connection;
  return { stream, sequencer, server, sources, latest, urls, open, connection };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A stream following an active run from seq 2. */
function following() {
  const world = setup();
  world.server.current = snapshot(2, 'gathering');
  world.stream.start(world.server.current);
  world.latest().open();
  return world;
}

describe('createSessionStream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('starting', () => {
    it('stays closed when nothing is running', () => {
      const { stream, sources, connection } = setup();

      stream.start(snapshot(9, 'awaiting_user'));

      expect(sources).toEqual([]);
      expect(connection()).toBe('closed');
    });

    it('follows an active run from the snapshot position', () => {
      const { stream, latest, urls, connection, sequencer } = setup();

      stream.start(snapshot(2, 'gathering'));
      expect(connection()).toBe('connecting');
      latest().open();
      latest().send(3, events.text);

      expect(urls()).toEqual(['after=2']);
      expect(connection()).toBe('live');
      expect(sequencer.get()).toMatchObject({ lastSeq: 3, texts: [{ seq: 3 }] });
    });
  });

  describe('when the run settles', () => {
    it('closes at once, reads the snapshot and stays closed', async () => {
      const { server, latest, sources, connection, sequencer } = following();
      server.current = snapshot(3, 'awaiting_user');

      latest().send(3, events.finished);

      expect(latest().readyState).toBe(2);
      expect(latest().listenerCount()).toBe(0);
      expect(connection()).toBe('closed');
      await wait(60_000);
      expect(server.loads).toBe(1);
      expect(sources).toHaveLength(1);
      expect(sequencer.get().run?.status).toBe('awaiting_user');
    });

    it('keeps what the stream applied when the snapshot adds nothing', async () => {
      const { server, latest, sequencer } = following();
      latest().send(3, events.text);
      // The same position, described without any history.
      server.current = snapshot(4, 'awaiting_user');

      latest().send(4, events.finished);
      await settle();

      expect(sequencer.get().texts).toEqual([{ seq: 3, text: 'Looking.' }]);
    });

    it('follows on if the log already holds more', async () => {
      const { server, latest, urls } = following();
      server.current = snapshot(7, 'gathering');

      latest().send(3, events.finished);
      await settle();

      expect(urls()).toEqual(['after=2', 'after=3']);
    });
  });

  describe('when the connection drops', () => {
    it('lets the browser reconnect and ignores what is replayed', () => {
      const { latest, sources, connection, sequencer } = following();
      latest().send(3, events.text);

      latest().drop();
      expect(connection()).toBe('reconnecting');
      latest().open();
      latest().send(3, events.text);
      latest().send(4, events.text);

      expect(sources).toHaveLength(1);
      expect(connection()).toBe('live');
      expect(sequencer.get().texts.map((entry) => entry.seq)).toEqual([3, 4]);
    });

    it('rebuilds from a snapshot when reconnecting keeps getting nowhere', async () => {
      const { server, latest, urls, stream } = following();
      server.current = snapshot(5, 'gathering');

      latest().drop();
      latest().drop();
      expect(server.loads).toBe(0);
      latest().drop();
      await wait(500);

      expect(server.loads).toBe(1);
      expect(urls()).toEqual(['after=2', 'after=5']);
      expect(stream.getStatus().resyncs).toBe(1);
    });

    it('counts only reconnects that brought nothing', async () => {
      const { server, latest, sources } = following();

      for (let seq = 3; seq < 9; seq += 1) {
        latest().drop();
        latest().drop();
        latest().send(seq, events.text);
      }
      await wait(60_000);

      expect(server.loads).toBe(0);
      expect(sources).toHaveLength(1);
    });
  });

  describe('when the server ends the stream and no run is active', () => {
    /** The stream that brings an action's result: the run is over, the log holds one event more. */
    function afterACommand() {
      const world = setup();
      world.stream.start(snapshot(4, 'awaiting_user'));
      world.server.current = snapshot(5, 'awaiting_user');
      world.stream.observe(world.server.current);
      world.latest().open();
      world.latest().send(5, events.text);
      return world;
    }

    it('reports no trouble, since the server has said everything', async () => {
      const { stream, latest, connection } = afterACommand();
      const seen: string[] = [];
      stream.subscribe(() => seen.push(connection()));

      latest().drop();
      latest().fail();
      await wait(60_000);

      expect(seen).not.toContain('reconnecting');
      expect(connection()).toBe('closed');
    });

    it('still reports it when the server cannot be reached', async () => {
      const { server, latest, connection } = afterACommand();
      server.failure = new Error('offline');

      latest().fail();
      await settle();

      expect(connection()).toBe('reconnecting');
    });

    it('stays silent through three failed retries', async () => {
      const { stream, server, latest, connection } = afterACommand();
      const seen: string[] = [];
      stream.subscribe(() => seen.push(connection()));

      latest().drop();
      latest().drop();
      latest().drop();
      await wait(60_000);

      expect(server.loads).toBe(1);
      expect(seen).not.toContain('reconnecting');
      expect(connection()).toBe('closed');
    });

    it('stays silent when the server closes again and again', async () => {
      const { stream, server, latest, connection } = afterACommand();
      const seen: string[] = [];
      stream.subscribe(() => seen.push(connection()));

      for (let round = 0; round < 4; round += 1) {
        latest().open();
        latest().drop();
        latest().open();
        latest().fail();
        await wait(20_000);
        server.current = snapshot(6 + round, 'awaiting_user');
        stream.observe(server.current);
        latest().open();
        latest().send(6 + round, events.text);
      }

      expect(seen).not.toContain('reconnecting');
    });
  });

  describe('after the server accepted a question', () => {
    /** The run is stored, and none of its events has arrived. */
    async function accepted() {
      const world = setup();
      world.stream.start(snapshot(4, 'awaiting_user'));
      world.server.current = snapshot(4, 'queued');
      world.stream.follow({ runStarted: true });
      await settle();
      return world;
    }

    it('reports a connection that drops before the first event', async () => {
      const { latest, connection } = await accepted();
      latest().open();

      latest().drop();

      expect(connection()).toBe('reconnecting');
    });

    it('reports it too when the stream was already open for something else', () => {
      const { stream, latest, connection } = setup();
      stream.start(snapshot(4, 'awaiting_user'));
      stream.observe(snapshot(5, 'awaiting_user'));
      latest().open();

      stream.follow({ runStarted: true });
      latest().drop();

      expect(connection()).toBe('reconnecting');
    });

    it('is silent again after the run has ended', async () => {
      const { stream, server, latest, connection } = await accepted();
      latest().open();
      latest().send(5, events.started);
      server.current = snapshot(6, 'awaiting_user');
      latest().send(6, events.finished);
      await settle();
      server.current = snapshot(7, 'awaiting_user');
      stream.observe(server.current);

      latest().drop();

      expect(connection()).toBe('connecting');
    });

    it('is silent again when the snapshot shows that no run is active', async () => {
      const { stream, server, latest, connection } = await accepted();
      server.current = snapshot(4, 'cancelled');
      latest().fail();
      await wait(1000);
      expect(connection()).toBe('closed');
      stream.observe(snapshot(5, 'cancelled'));

      latest().drop();

      expect(connection()).toBe('connecting');
    });
  });

  describe('when a snapshot never answers', () => {
    it('says so after 10 seconds, asks again, and ignores the late answer', async () => {
      const world = setup();
      const answers: ((value: SessionSnapshot) => void)[] = [];
      const stream = createSessionStream({
        sequencer: world.sequencer,
        open: (after) => {
          const source = new FakeEventSource(`after=${String(after)}`);
          world.sources.push(source);
          return source;
        },
        loadSnapshot: () => new Promise((resolve) => answers.push(resolve)),
        classify: () => 'retry',
      });
      stream.start(snapshot(4, 'awaiting_user'));
      stream.follow();
      const connection = () => stream.getStatus().connection;

      await wait(9_999);
      expect(connection()).toBe('closed');
      expect(answers).toHaveLength(1);
      await wait(1);
      expect(connection()).toBe('reconnecting');
      await wait(500);
      expect(answers).toHaveLength(2);

      answers[0]?.(snapshot(9, 'gathering'));
      await settle();
      expect(world.sources).toEqual([]);
      answers[1]?.(snapshot(4, 'awaiting_user'));
      await settle();
      expect(connection()).toBe('closed');
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('once trouble is shown during an active run', () => {
    it('keeps saying so over new connections until an event arrives', async () => {
      const { stream, server, latest, connection } = following();
      server.current = snapshot(2, 'gathering');
      latest().drop();
      const seen: string[] = [];
      stream.subscribe(() => seen.push(connection()));

      latest().open();
      latest().fail();
      await wait(500);
      latest().open();
      latest().fail();
      await wait(1000);
      latest().open();
      expect(new Set(seen)).toEqual(new Set(['reconnecting']));

      latest().send(3, events.text);
      expect(connection()).toBe('live');
    });

    it('takes it back on a connection that holds when a snapshot shows nothing was missed', async () => {
      const { server, sources, latest, connection } = following();
      server.current = snapshot(2, 'gathering');
      latest().drop();

      latest().open();
      await wait(999);
      expect(server.loads).toBe(0);
      expect(connection()).toBe('reconnecting');
      await wait(1);

      expect(connection()).toBe('live');
      expect(server.loads).toBe(1);
      expect(sources).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('keeps saying so while the snapshot holds events that have not arrived', async () => {
      const { server, latest, connection } = following();
      server.current = snapshot(3, 'gathering');
      latest().drop();

      latest().open();
      await wait(20_000);
      expect(connection()).toBe('reconnecting');

      latest().send(3, events.text);
      expect(connection()).toBe('live');
    });

    it('asks again when that snapshot fails, and no more once an event has arrived', async () => {
      const { server, latest, connection } = following();
      server.current = snapshot(2, 'gathering');
      server.failure = new Error('offline');
      latest().drop();
      latest().open();
      await wait(1000);
      expect(connection()).toBe('reconnecting');
      expect(server.loads).toBe(1);
      await wait(500);
      expect(server.loads).toBe(2);

      latest().send(3, events.text);
      await wait(60_000);

      expect(connection()).toBe('live');
      expect(server.loads).toBe(2);
    });

    it('takes it back once a complete snapshot has replaced the view', async () => {
      const { server, latest, connection } = following();
      server.current = snapshot(5, 'gathering');

      latest().drop();
      latest().drop();
      expect(connection()).toBe('reconnecting');
      latest().drop();
      await settle();

      expect(connection()).toBe('connecting');
    });
  });

  describe('when the browser gives up', () => {
    it('stops for good if the server has nothing more', async () => {
      const { server, latest, sources, connection } = following();
      server.current = snapshot(2, 'awaiting_user');

      latest().fail();
      await wait(60_000);

      expect(sources).toHaveLength(1);
      expect(connection()).toBe('closed');
      expect(server.loads).toBe(1);
    });

    it('reconnects itself, from the last applied event, while a run is active', async () => {
      const { server, latest, urls, connection } = following();
      latest().send(3, events.text);
      server.current = snapshot(3, 'gathering');

      latest().fail();
      await settle();
      expect(connection()).toBe('reconnecting');
      expect(urls()).toHaveLength(1);
      await wait(500);

      expect(urls()).toEqual(['after=2', 'after=3']);
    });

    it('backs off exponentially up to ten seconds', async () => {
      const { latest, sources } = following();
      const waited: number[] = [];

      for (let round = 0; round < 7; round += 1) {
        latest().fail();
        await settle();
        const before = sources.length;
        let elapsed = 0;
        while (sources.length === before) {
          await wait(500);
          elapsed += 500;
        }
        waited.push(elapsed);
      }

      expect(waited).toEqual([500, 1000, 2000, 4000, 8000, 10_000, 10_000]);
    });

    it('waits out a 429 on a reconnect and resumes from the last applied event', async () => {
      const { server, latest, sources, urls, connection, sequencer } = following();
      latest().send(3, events.text);
      server.current = snapshot(3, 'gathering');

      // The browser's own reconnect is refused with 429 (stream opens per minute), and an
      // EventSource closes for good on any answer that is not a stream.
      latest().drop();
      latest().fail();
      let refused = 0;
      for (let elapsed = 0; elapsed < 60_000; elapsed += 500) {
        await wait(500);
        expect(connection()).toBe('reconnecting');
        const source = latest();
        if (source.readyState === 0) {
          refused += 1;
          source.fail();
        }
      }
      expect(refused).toBeGreaterThan(3);
      await wait(10_000);
      latest().open();
      latest().send(4, events.text);

      expect(new Set(urls().slice(1))).toEqual(new Set(['after=3']));
      expect(sources.filter((source) => source.readyState !== 2)).toHaveLength(1);
      expect(connection()).toBe('live');
      expect(sequencer.get()).toMatchObject({ lastSeq: 4 });
    });

    it('keeps trying while the snapshot cannot be read', async () => {
      const { server, latest, urls, connection } = following();
      server.failure = new Error('offline');

      latest().fail();
      await wait(500);
      expect(server.loads).toBe(2);
      expect(connection()).toBe('reconnecting');
      server.failure = null;
      await wait(10_000);

      expect(urls()).toEqual(['after=2', 'after=2']);
    });

    it.each(['signed_out', 'unavailable'] as const)('gives up when %s', async (kind) => {
      const { server, latest, sources, connection } = following();
      server.failure = new Error(kind);

      latest().fail();
      await wait(60_000);

      expect(connection()).toBe(kind);
      expect(server.loads).toBe(1);
      expect(sources).toHaveLength(1);
    });

    it('takes the server at its word when it is behind the browser', async () => {
      const { server, latest, urls, sequencer } = following();
      latest().send(3, events.text);
      server.current = snapshot(1, 'gathering');

      latest().fail();
      await wait(500);

      expect(sequencer.get()).toMatchObject({ lastSeq: 1, texts: [] });
      expect(urls()).toEqual(['after=2', 'after=1']);
    });

    it('does not follow a closed session', async () => {
      const { server, latest, sources, connection } = following();
      server.current = snapshot(9, 'gathering', {
        session: { ...snapshot(9).session, status: 'closed' },
      });

      latest().fail();
      await wait(60_000);

      expect(sources).toHaveLength(1);
      expect(connection()).toBe('closed');
    });
  });

  describe('when events cannot be applied', () => {
    it('closes the source and rebuilds from a snapshot', async () => {
      const { server, latest, sources, urls, stream, sequencer } = following();
      server.current = snapshot(6, 'gathering');

      latest().send(5, events.text);

      expect(sources[0]?.readyState).toBe(2);
      await wait(500);
      expect(urls()).toEqual(['after=2', 'after=6']);
      expect(stream.getStatus().resyncs).toBe(1);
      expect(sequencer.get().lastSeq).toBe(6);
    });
  });

  describe('being told about changes', () => {
    it('looks for work after a command, unless it is already following', async () => {
      const { stream, server, urls, sources } = setup();
      stream.start(snapshot(0));
      server.current = snapshot(2, 'gathering');

      stream.follow();
      await settle();
      stream.follow();
      await settle();

      expect(urls()).toEqual(['after=0']);
      expect(server.loads).toBe(1);
      expect(sources).toHaveLength(1);
    });

    it('follows a newer snapshot seen elsewhere, and ignores an older one', () => {
      const { stream, urls } = setup();
      stream.start(snapshot(5, 'awaiting_user'));

      stream.observe(snapshot(3, 'gathering'));
      stream.observe(snapshot(5, 'awaiting_user'));
      expect(urls()).toEqual([]);
      stream.observe(snapshot(7, 'gathering'));
      stream.observe(snapshot(9, 'gathering'));

      expect(urls()).toEqual(['after=5']);
    });

    it('leaves a scheduled reconnect alone', async () => {
      const { stream, latest, urls } = following();
      latest().fail();
      await settle();

      stream.observe(snapshot(2, 'gathering'));

      expect(urls()).toHaveLength(1);
    });
  });

  describe('stopping', () => {
    it('closes the source and removes every listener and timer', async () => {
      const { stream, latest, sources } = following();
      latest().fail();
      await settle();
      expect(vi.getTimerCount()).toBe(1);

      stream.stop();

      expect(vi.getTimerCount()).toBe(0);
      await wait(60_000);
      expect(sources).toHaveLength(1);
      expect(latest().listenerCount()).toBe(0);
    });

    it('closes a live source', () => {
      const { stream, latest } = following();

      stream.stop();

      expect(latest().readyState).toBe(2);
      expect(latest().listenerCount()).toBe(0);
    });

    it('ignores a snapshot that arrives afterwards', async () => {
      const world = following();
      let deliver: (value: SessionSnapshot) => void = () => undefined;
      const stream = createSessionStream({
        sequencer: createSessionSequencer({ store: createSurfaceStore() }),
        open: (after) => {
          const source = new FakeEventSource(`after=${String(after)}`);
          world.sources.push(source);
          return source;
        },
        loadSnapshot: () => new Promise((resolve) => (deliver = resolve)),
        classify: () => 'retry',
      });
      stream.start(snapshot(1, 'gathering'));
      world.latest().fail();
      const opened = world.sources.length;

      stream.stop();
      deliver(snapshot(4, 'gathering'));
      await wait(60_000);

      expect(world.sources).toHaveLength(opened);
    });

    it('can start again and then holds exactly one open source', () => {
      const { stream, open, sources } = setup();
      const first = snapshot(2, 'gathering');

      stream.start(first);
      stream.stop();
      stream.start(first);

      expect(sources).toHaveLength(2);
      expect(open()).toHaveLength(1);
    });
  });
});
