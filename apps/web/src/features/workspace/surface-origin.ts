import type { SurfaceOrigin } from '@caselens/contracts';
import type { SessionSequencer, SurfaceStore } from '@caselens/renderer';

const AWAITING_USER_WORDS: Readonly<Record<SurfaceOrigin, string>> = {
  agent: 'Ready for you to review',
  template_model_off: 'Finished without the AI model',
  template_view_failed: 'Finished',
  unknown: 'Finished',
};

/** The status of a run that waits for the person, named after the view on screen. */
export const awaitingUserWord = (origin: SurfaceOrigin | null): string =>
  AWAITING_USER_WORDS[origin ?? 'unknown'];

export interface SurfaceOriginTracking {
  /** The store to hand to the sequencer: a new view never shows under the origin of the last. */
  readonly store: SurfaceStore;
  /** Wraps the sequencer so that the origin follows every snapshot and event it applies. */
  readonly follow: (sequencer: SessionSequencer) => SessionSequencer;
  /** `null`: there is no view. */
  readonly get: () => SurfaceOrigin | null;
  readonly subscribe: (listener: () => void) => () => void;
}

export function trackSurfaceOrigin(store: SurfaceStore): SurfaceOriginTracking {
  let origin: SurfaceOrigin | null = store.get() === null ? null : 'unknown';
  const listeners = new Set<() => void>();

  const set = (next: SurfaceOrigin | null) => {
    if (next === origin) return;
    origin = next;
    for (const listener of [...listeners]) listener();
  };

  return {
    store: {
      ...store,
      replace: (input) => {
        // Until the server's origin for the new view is applied, nothing is claimed.
        set('unknown');
        return store.replace(input);
      },
    },

    follow: (sequencer) => ({
      ...sequencer,
      reset: (snapshot) => {
        sequencer.reset(snapshot);
        if (snapshot.surface !== null) set(snapshot.surfaceOrigin ?? 'unknown');
        else if (store.get() === null) set(null);
      },
      attach: (source, observer) =>
        sequencer.attach(source, {
          ...observer,
          onEvent: (event) => {
            if (event.type === 'surface.snapshot') set(event.payload.origin ?? 'unknown');
            observer.onEvent?.(event);
          },
        }),
    }),

    get: () => origin,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
