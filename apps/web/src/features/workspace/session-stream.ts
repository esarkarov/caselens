import {
  ACTIVE_RUN_STATUSES,
  type RunStatus,
  type ServerEvent,
  type SessionSnapshot,
} from '@caselens/contracts';
import type { EventSourceLike, SessionSequencer } from '@caselens/renderer';

export type Connection =
  'connecting' | 'live' | 'reconnecting' | 'closed' | 'signed_out' | 'unavailable';

export interface StreamStatus {
  readonly connection: Connection;
  /** How often the stream had to be rebuilt from a snapshot because its events could not apply. */
  readonly resyncs: number;
}

export interface SessionStreamDeps {
  readonly sequencer: SessionSequencer;
  readonly open: (after: number) => EventSourceLike;
  readonly loadSnapshot: () => Promise<SessionSnapshot>;
  /** Tells errors that retrying cannot fix from those it can. */
  readonly classify: (error: unknown) => 'signed_out' | 'unavailable' | 'retry';
  /** Every event the sequencer applied, after it applied it. */
  readonly onEvent?: (event: ServerEvent) => void;
}

export interface SessionStream {
  readonly getStatus: () => StreamStatus;
  readonly subscribe: (listener: () => void) => () => void;
  /** Adopts the first snapshot and follows the session if a run is active. */
  readonly start: (snapshot: SessionSnapshot) => void;
  /** A snapshot read elsewhere: an idle stream follows it if it shows more than was applied. */
  readonly observe: (snapshot: SessionSnapshot) => void;
  /** A command changed the session: an idle stream looks for what it has to follow. */
  readonly follow: () => void;
  readonly stop: () => void;
}

const SOURCE_CLOSED = 2;
const MAX_FRUITLESS_RECONNECTS = 3;
const FIRST_DELAY_MS = 500;
const MAX_DELAY_MS = 10_000;

export const isActiveRun = (status: RunStatus | undefined): boolean =>
  status !== undefined && (ACTIVE_RUN_STATUSES as readonly RunStatus[]).includes(status);

const settles = (event: ServerEvent): boolean =>
  event.type === 'run.finished' || event.type === 'run.error' || event.type === 'run.cancelled';

export function createSessionStream(deps: SessionStreamDeps): SessionStream {
  const { sequencer } = deps;
  const listeners = new Set<() => void>();
  let status: StreamStatus = { connection: 'closed', resyncs: 0 };
  let running = false;
  /** Bumped whenever pending work becomes obsolete. */
  let generation = 0;
  let release: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let loading = false;
  let delays = 0;
  let fruitless = 0;

  const set = (patch: Partial<StreamStatus>) => {
    status = { ...status, ...patch };
    for (const listener of [...listeners]) listener();
  };

  const interrupt = () => {
    generation += 1;
    clearTimeout(timer);
    timer = undefined;
    loading = false;
    release?.();
    release = undefined;
  };

  const later = (work: () => void) => {
    const delay = Math.min(MAX_DELAY_MS, FIRST_DELAY_MS * 2 ** delays);
    delays += 1;
    timer = setTimeout(() => {
      timer = undefined;
      work();
    }, delay);
  };

  const withSnapshot = (apply: (snapshot: SessionSnapshot) => void, retry: () => void) => {
    const mine = generation;
    loading = true;
    deps.loadSnapshot().then(
      (snapshot) => {
        if (mine !== generation) return;
        loading = false;
        apply(snapshot);
      },
      (error: unknown) => {
        if (mine !== generation) return;
        loading = false;
        const kind = deps.classify(error);
        if (kind !== 'retry') {
          set({ connection: kind });
          return;
        }
        set({ connection: 'reconnecting' });
        later(retry);
      },
    );
  };

  const hasMore = (snapshot: SessionSnapshot) =>
    snapshot.session.status !== 'closed' &&
    (snapshot.seq > sequencer.get().lastSeq || isActiveRun(snapshot.run?.status));

  const connect = (connection: 'connecting' | 'reconnecting') => {
    interrupt();
    if (!running) return;
    const source = deps.open(sequencer.get().lastSeq);
    const detach = sequencer.attach(source, {
      onEvent: (event) => {
        delays = 0;
        fruitless = 0;
        deps.onEvent?.(event);
        if (!settles(event)) return;
        // Nothing more is coming for this run, so don't wait for the server to say so.
        interrupt();
        set({ connection: 'closed' });
        recover('now');
      },
      onProblem: () => {
        interrupt();
        set({ connection: 'reconnecting', resyncs: status.resyncs + 1 });
        resync();
      },
    });
    const onOpen = () => {
      set({ connection: 'live' });
    };
    const onError = () => {
      // With no active run the server ends a stream once it has said everything: nothing is wrong.
      const ended = isActiveRun(sequencer.get().run?.status) ? 'reconnecting' : 'connecting';
      // Any answer other than a stream closes an EventSource for good: a 204, but also the
      // proxy's 500 while the API restarts.
      if (source.readyState === SOURCE_CLOSED) {
        interrupt();
        set({ connection: ended });
        recover('later');
        return;
      }
      set({ connection: ended });
      fruitless += 1;
      // The browser keeps resuming at the same place and gets nowhere: start from a snapshot.
      if (fruitless < MAX_FRUITLESS_RECONNECTS) return;
      fruitless = 0;
      interrupt();
      set({ resyncs: status.resyncs + 1 });
      resync();
    };
    source.addEventListener('open', onOpen);
    source.addEventListener('error', onError);
    release = () => {
      detach();
      source.removeEventListener('open', onOpen);
      source.removeEventListener('error', onError);
      source.close();
    };
    set({ connection });
  };

  /** Asks the server what is left, then follows it or stops. */
  function recover(when: 'now' | 'later') {
    withSnapshot(
      (snapshot) => {
        // Otherwise what the stream applied stands, with whatever the viewer did to the view.
        if (snapshot.seq < sequencer.get().lastSeq) sequencer.reset(snapshot);
        if (!hasMore(snapshot)) {
          delays = 0;
          set({ connection: 'closed' });
        } else if (when === 'now') {
          connect('connecting');
        } else {
          set({ connection: 'reconnecting' });
          later(() => {
            connect('reconnecting');
          });
        }
      },
      () => {
        recover(when);
      },
    );
  }

  /** Replaces everything applied so far with the snapshot. */
  function resync() {
    withSnapshot((snapshot) => {
      sequencer.reset(snapshot);
      if (!hasMore(snapshot)) {
        set({ connection: 'closed' });
        return;
      }
      later(() => {
        connect('reconnecting');
      });
    }, resync);
  }

  return {
    getStatus: () => status,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    start: (snapshot) => {
      running = true;
      if (snapshot.seq >= sequencer.get().lastSeq) sequencer.reset(snapshot);
      if (hasMore(snapshot)) connect('connecting');
      else set({ connection: 'closed' });
    },

    observe: (snapshot) => {
      const idle = release === undefined && timer === undefined && !loading;
      if (!running || !idle || status.connection !== 'closed') return;
      if (snapshot.seq >= sequencer.get().lastSeq && hasMore(snapshot)) connect('connecting');
    },

    follow: () => {
      if (!running || release !== undefined) return;
      interrupt();
      delays = 0;
      recover('now');
    },

    stop: () => {
      running = false;
      interrupt();
    },
  };
}
