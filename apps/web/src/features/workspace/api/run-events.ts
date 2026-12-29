import type { SequencedEvent } from '@caselens/contracts';
import type { SessionSequencer } from '@caselens/renderer';

export interface RunEventsTracking {
  /** Wraps the sequencer so that the events follow every snapshot and event it applies. */
  readonly follow: (sequencer: SessionSequencer) => SessionSequencer;
  /** The events of the latest run, views included as far as the stream brought them. */
  readonly get: () => readonly SequencedEvent[];
  readonly subscribe: (listener: () => void) => () => void;
}

/**
 * The sequencer keeps a lookup's server text but not its row count, and no view's origin, so the
 * events themselves are kept for the panes that need them.
 */
export function trackRunEvents(): RunEventsTracking {
  let entries: readonly SequencedEvent[] = [];
  const listeners = new Set<() => void>();

  const set = (next: readonly SequencedEvent[]) => {
    entries = next;
    for (const listener of [...listeners]) listener();
  };

  return {
    follow: (sequencer) => ({
      ...sequencer,
      reset: (snapshot) => {
        sequencer.reset(snapshot);
        const runId = snapshot.run?.id;
        set(
          snapshot.activity.filter(
            ({ event }) => 'runId' in event.payload && event.payload.runId === runId,
          ),
        );
      },
      attach: (source, observer) =>
        sequencer.attach(source, {
          ...observer,
          onEvent: (event) => {
            const entry = { seq: sequencer.get().lastSeq, event };
            set(event.type === 'run.started' ? [entry] : [...entries, entry]);
            observer.onEvent?.(event);
          },
        }),
    }),

    get: () => entries,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
