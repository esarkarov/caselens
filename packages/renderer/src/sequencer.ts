import {
  EVENT_PAYLOADS,
  ServerEvent,
  type RunErrorCode,
  type RunPhase,
  type RunStatus,
  type SessionSnapshot,
  type ToolName,
} from '@caselens/contracts';

import type { SurfaceStore } from './store';

interface SourceMessage {
  readonly data?: unknown;
  readonly lastEventId?: string;
}

/** The part of `EventSource` the sequencer uses. The host creates it, and the host closes it. */
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (message: SourceMessage) => void): void;
  removeEventListener(type: string, listener: (message: SourceMessage) => void): void;
  close(): void;
}

/** Why a source can no longer be applied. The host reloads the snapshot and attaches anew. */
export type SequencerProblem =
  | { readonly kind: 'gap'; readonly expected: number; readonly received: number }
  | { readonly kind: 'invalid_event'; readonly seq: number | null }
  | { readonly kind: 'surface'; readonly seq: number };

export interface SessionState {
  /** Everything up to and including this sequence number has been applied. */
  readonly lastSeq: number;
  readonly run: {
    readonly id: string;
    readonly status: RunStatus;
    readonly phase: RunPhase | null;
    readonly errorCode: RunErrorCode | null;
    readonly errorMessage: string | null;
  } | null;
  readonly phases: readonly { readonly seq: number; readonly label: string }[];
  readonly tools: readonly {
    readonly seq: number;
    readonly toolCallId: string;
    readonly tool: ToolName;
    readonly outcome: 'running' | 'ok' | 'failed';
    readonly summary: string | null;
  }[];
  readonly texts: readonly { readonly seq: number; readonly text: string }[];
}

export interface SessionSequencer {
  readonly get: () => SessionState;
  readonly subscribe: (listener: () => void) => () => void;
  /** Adopts a snapshot: its surface, its run and everything up to its `seq`. */
  readonly reset: (snapshot: SessionSnapshot) => void;
  /**
   * Applies the events of `source` in order until the returned function is called or the source
   * reports a problem. Events at or below `lastSeq` are repeats and are ignored.
   */
  readonly attach: (
    source: EventSourceLike,
    observer: {
      readonly onEvent?: (event: ServerEvent) => void;
      readonly onProblem: (problem: SequencerProblem) => void;
    },
  ) => () => void;
}

type RunEvent = Exclude<
  ServerEvent,
  { type: 'surface.snapshot' | 'surface.patch' | 'action.result' | 'approval.updated' }
>;
type Run = NonNullable<SessionState['run']>;

const isRunEvent = (event: ServerEvent): event is RunEvent =>
  event.type !== 'surface.snapshot' &&
  event.type !== 'surface.patch' &&
  event.type !== 'action.result' &&
  event.type !== 'approval.updated';

const EMPTY: SessionState = { lastSeq: 0, run: null, phases: [], tools: [], texts: [] };

const newRun = (id: string): Run => ({
  id,
  status: 'queued',
  phase: null,
  errorCode: null,
  errorMessage: null,
});

function finishTool(
  tools: SessionState['tools'],
  seq: number,
  payload: Extract<ServerEvent, { type: 'tool.finished' }>['payload'],
): SessionState['tools'] {
  const done = {
    outcome: payload.ok ? ('ok' as const) : ('failed' as const),
    summary: payload.summary,
  };
  // A retried run numbers its calls again, so only a call that is still running can finish.
  const at = tools.findLastIndex(
    (tool) => tool.toolCallId === payload.toolCallId && tool.outcome === 'running',
  );
  if (at === -1) {
    return [...tools, { seq, toolCallId: payload.toolCallId, tool: payload.tool, ...done }];
  }
  return tools.map((tool, index) => (index === at ? { ...tool, ...done } : tool));
}

function applyRunEvent(state: SessionState, seq: number, event: RunEvent): SessionState {
  const { runId } = event.payload;
  const continued = event.type !== 'run.started' && state.run?.id === runId ? state.run : null;
  const run = continued ?? newRun(runId);
  const next = { ...(continued ? state : EMPTY), lastSeq: seq, run };

  switch (event.type) {
    case 'run.started':
      return next;
    case 'run.phase':
      return {
        ...next,
        run: {
          ...run,
          status: event.payload.phase,
          phase: event.payload.phase,
          errorCode: null,
          errorMessage: null,
        },
        phases: [...next.phases, { seq, label: event.payload.label }],
      };
    case 'text.delta':
      return { ...next, texts: [...next.texts, { seq, text: event.payload.text }] };
    case 'tool.started':
      return {
        ...next,
        tools: [
          ...next.tools,
          {
            seq,
            toolCallId: event.payload.toolCallId,
            tool: event.payload.tool,
            outcome: 'running',
            summary: null,
          },
        ],
      };
    case 'tool.finished':
      return { ...next, tools: finishTool(next.tools, seq, event.payload) };
    case 'run.finished':
      return { ...next, run: { ...run, status: event.payload.status } };
    case 'run.error':
      return {
        ...next,
        run: {
          ...run,
          status: event.payload.code === 'interrupted' ? 'interrupted' : 'failed',
          errorCode: event.payload.code,
          errorMessage: event.payload.message,
        },
      };
    case 'run.cancelled':
      return { ...next, run: { ...run, status: 'cancelled' } };
  }
}

function fromSnapshot(snapshot: SessionSnapshot): SessionState {
  const replayed = snapshot.activity.reduce(
    (state, { seq, event }) => (isRunEvent(event) ? applyRunEvent(state, seq, event) : state),
    EMPTY,
  );
  const { run } = snapshot;
  if (run === null) return { ...EMPTY, lastSeq: snapshot.seq };
  const sameRun = replayed.run?.id === run.id;
  const known = sameRun ? replayed : EMPTY;
  return {
    ...known,
    lastSeq: snapshot.seq,
    // The snapshot's run row is the authority; the activity only adds its history.
    run: {
      id: run.id,
      status: run.status,
      phase: run.phase,
      errorCode: run.errorCode,
      errorMessage: known.run?.errorMessage ?? null,
    },
  };
}

function parseEvent(type: string, data: unknown): ServerEvent | null {
  if (typeof data !== 'string') return null;
  try {
    const parsed = ServerEvent.safeParse(JSON.parse(data));
    return parsed.success && parsed.data.type === type ? parsed.data : null;
  } catch {
    return null;
  }
}

export function createSessionSequencer({
  store,
}: {
  readonly store: SurfaceStore;
}): SessionSequencer {
  let state = EMPTY;
  const listeners = new Set<() => void>();

  const set = (next: SessionState) => {
    state = next;
    for (const listener of [...listeners]) listener();
  };

  const applySurface = (event: ServerEvent): boolean => {
    try {
      if (event.type === 'surface.snapshot') store.replace(event.payload.surface);
      else if (event.type === 'surface.patch') {
        if (store.apply(event.payload.patch).rev !== event.payload.rev) return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  return {
    get: () => state,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reset: (snapshot) => {
      if (snapshot.surface !== null) store.replace(snapshot.surface);
      set(fromSnapshot(snapshot));
    },

    attach: (source, observer) => {
      let attached = true;
      const subscriptions = Object.keys(EVENT_PAYLOADS).map((type) => {
        const listener = (message: SourceMessage) => {
          if (!attached) return;
          const seq = Number(message.lastEventId);
          if (!Number.isSafeInteger(seq) || seq < 1) {
            fail({ kind: 'invalid_event', seq: null });
            return;
          }
          if (seq <= state.lastSeq) return;
          if (seq !== state.lastSeq + 1) {
            fail({ kind: 'gap', expected: state.lastSeq + 1, received: seq });
            return;
          }
          const event = parseEvent(type, message.data);
          if (event === null) {
            fail({ kind: 'invalid_event', seq });
            return;
          }
          if (isRunEvent(event)) {
            set(applyRunEvent(state, seq, event));
          } else {
            if (!applySurface(event)) {
              fail({ kind: 'surface', seq });
              return;
            }
            set({ ...state, lastSeq: seq });
          }
          observer.onEvent?.(event);
        };
        source.addEventListener(type, listener);
        return [type, listener] as const;
      });

      const detach = () => {
        if (!attached) return;
        attached = false;
        for (const [type, listener] of subscriptions) source.removeEventListener(type, listener);
      };
      function fail(problem: SequencerProblem) {
        detach();
        observer.onProblem(problem);
      }
      return detach;
    },
  };
}
