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
  readonly follow: (command?: {
    /** The server accepted a run whose first event has not arrived yet. */
    readonly runStarted: boolean;
  }) => void;
  readonly stop: () => void;
}

const SOURCE_CLOSED = 2;
const SNAPSHOT_TIME_LIMIT_MS = 10_000;
/** A server that keeps closing the stream never lets a connection hold this long. */
const HELD_MS = 1000;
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
  let timeLimit: ReturnType<typeof setTimeout> | undefined;
  let loading = false;
  let delays = 0;
  let fruitless = 0;
  /** A run was accepted, and nothing the sequencer applied shows it yet. */
  let runExpected = false;

  const runIsActive = () => runExpected || isActiveRun(sequencer.get().run?.status);

  const set = (patch: Partial<StreamStatus>) => {
    status = { ...status, ...patch };
    for (const listener of [...listeners]) listener();
  };

  /** Drops pending work, and leaves an open stream alone. */
  const forget = () => {
    generation += 1;
    clearTimeout(timer);
    timer = undefined;
    clearTimeout(timeLimit);
    loading = false;
  };

  const interrupt = () => {
    forget();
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
    let waiting = true;
    /** False once this read is obsolete or was already given up. */
    const settle = (): boolean => {
      if (mine !== generation || !waiting) return false;
      waiting = false;
      loading = false;
      clearTimeout(timeLimit);
      return true;
    };
    const tryAgain = () => {
      set({ connection: 'reconnecting' });
      later(retry);
    };
    loading = true;
    timeLimit = setTimeout(() => {
      if (settle()) tryAgain();
    }, SNAPSHOT_TIME_LIMIT_MS);
    deps.loadSnapshot().then(
      (snapshot) => {
        if (settle()) apply(snapshot);
      },
      (error: unknown) => {
        if (!settle()) return;
        const kind = deps.classify(error);
        if (kind === 'retry') {
          tryAgain();
          return;
        }
        interrupt();
        set({ connection: kind });
      },
    );
  };

  /** A quiet run sends no event, so only a snapshot can say that nothing was missed. */
  const checkForMissed = () => {
    withSnapshot((snapshot) => {
      if (snapshot.seq <= sequencer.get().lastSeq) set({ connection: 'live' });
    }, checkForMissed);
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
        if (settles(event) || isActiveRun(sequencer.get().run?.status)) runExpected = false;
        if (status.connection !== 'live') {
          forget();
          set({ connection: 'live' });
        }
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
      // A connection alone brings nothing that was missed, so reported trouble stays.
      if (status.connection !== 'reconnecting') {
        set({ connection: 'live' });
        return;
      }
      forget();
      timer = setTimeout(() => {
        timer = undefined;
        checkForMissed();
      }, HELD_MS);
    };
    const onError = () => {
      forget();
      // With no active run the server ends a stream once it has said everything: nothing is wrong.
      const ended =
        runIsActive() || status.connection === 'reconnecting' ? 'reconnecting' : 'connecting';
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
    if (status.connection !== 'reconnecting') set({ connection });
  };

  /** Asks the server what is left, then follows it or stops. */
  function recover(when: 'now' | 'later') {
    withSnapshot(
      (snapshot) => {
        // Otherwise what the stream applied stands, with whatever the viewer did to the view.
        if (snapshot.seq < sequencer.get().lastSeq) sequencer.reset(snapshot);
        if (!hasMore(snapshot)) {
          delays = 0;
          runExpected = false;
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
      runExpected = false;
      if (!hasMore(snapshot)) {
        set({ connection: 'closed' });
        return;
      }
      // The page now shows all the server had, so nothing on it is out of date.
      set({ connection: 'connecting' });
      later(() => {
        connect('connecting');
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

    follow: (command) => {
      if (command?.runStarted === true) runExpected = true;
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
