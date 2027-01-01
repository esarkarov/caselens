import { withLogFields, type LogComponent } from '../logging';

export interface Sweep {
  /** One pass now, then one per interval; a second call changes nothing. */
  start(intervalMs: number): void;
  /** Starts no pass any more and waits for the one that is still running. */
  stop(): Promise<void>;
}

/**
 * A pass over the database on a timer. Whoever closes the pool awaits `stop` first. A pass asks
 * `isStopping` between two rows, so that a long one ends early.
 */
export function createSweep({
  component,
  pass,
  onError,
}: {
  readonly component: LogComponent;
  readonly pass: (isStopping: () => boolean) => Promise<unknown>;
  readonly onError: (error: unknown) => void;
}): Sweep {
  const running = new Set<Promise<void>>();
  let timer: NodeJS.Timeout | undefined;
  let stopping = false;

  const tick = () => {
    const current: Promise<void> = pass(() => stopping)
      .then(() => undefined, onError)
      .finally(() => {
        running.delete(current);
      });
    running.add(current);
  };

  return {
    start(intervalMs) {
      if (timer) return;
      stopping = false;
      withLogFields({ component }, () => {
        tick();
        timer = setInterval(tick, intervalMs);
      });
    },

    async stop() {
      stopping = true;
      if (timer) clearInterval(timer);
      timer = undefined;
      await Promise.all(running);
    },
  };
}
