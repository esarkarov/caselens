import { applyPatch, RevMismatch } from './reducer';
import type { Surface, SurfacePatch } from './ui-schema';
import type { SurfaceStore } from './renderer';

interface Base {
  seq: number; // per-session, gap-free, assigned by the server when the event is persisted
  sessionId: string;
  runId?: string;
  ts: string;
}

/** Names in comments are the nearest AG-UI event; mapping is a design choice, verify in the Phase 1 spike. */
export type ServerEvent = Base &
  (
    | { type: 'run.started'; payload: { runId: string } } //           RUN_STARTED
    | { type: 'run.phase'; payload: { phase: 'triage' | 'investigate' | 'compose' | 'await_user' | 'act' | 'done'; label: string } } // STEP_STARTED / STEP_FINISHED
    | { type: 'text.delta'; payload: { messageId: string; delta: string } } // TEXT_MESSAGE_CONTENT
    | { type: 'tool.started'; payload: { toolCallId: string; name: string } } // TOOL_CALL_START
    | { type: 'tool.finished'; payload: { toolCallId: string; ok: boolean; summary: string } } // TOOL_CALL_RESULT
    | { type: 'surface.snapshot'; payload: { surface: Surface } } //   STATE_SNAPSHOT or ACTIVITY_SNAPSHOT
    | { type: 'surface.patch'; payload: { patch: SurfacePatch } } //   STATE_DELTA or ACTIVITY_DELTA
    | { type: 'action.result'; payload: { requestId: string; status: 'executed' | 'denied' | 'needs_higher_approval'; summary: string } } // CUSTOM
    | { type: 'run.finished'; payload: { runId: string } } //           RUN_FINISHED
    | { type: 'run.error'; payload: { runId: string; code: string; message: string } } // RUN_ERROR
    | { type: 'run.cancelled'; payload: { runId: string } } //         CUSTOM
  );

export type PushResult = 'applied' | 'duplicate' | 'gap';

/** Applies events strictly in order; duplicates are dropped; a gap asks for a snapshot instead of guessing. */
export function createSequencer(onApply: (e: ServerEvent) => void, onGap: (lastSeq: number) => void) {
  let last = 0;
  return {
    push(e: ServerEvent): PushResult {
      if (e.seq <= last) return 'duplicate';
      if (e.seq !== last + 1) {
        onGap(last);
        return 'gap';
      }
      last = e.seq;
      onApply(e);
      return 'applied';
    },
    /** After loading a snapshot taken at `seq`, continue from there. */
    resetTo(seq: number) {
      last = seq;
    },
    get last() {
      return last;
    },
  };
}

/** Client-side wiring: sequencer plus surface store. A rev mismatch falls back to a snapshot. */
export function createClientSession(store: SurfaceStore, requestSnapshot: () => void) {
  const apply = (e: ServerEvent) => {
    switch (e.type) {
      case 'surface.snapshot':
        store.set(e.payload.surface);
        break;
      case 'surface.patch': {
        const current = store.get();
        if (!current) return requestSnapshot();
        try {
          store.set(applyPatch(current, e.payload.patch));
        } catch (err) {
          if (err instanceof RevMismatch) return requestSnapshot();
          throw err;
        }
        break;
      }
      default:
        break; // other events feed the status bar, the message list and so on
    }
  };
  return createSequencer(apply, requestSnapshot);
}
