import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSweep } from './index';

describe('createSweep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for the pass that is still running, which learns that it should end', async () => {
    const gate = Promise.withResolvers<undefined>();
    const seen: boolean[] = [];
    const sweep = createSweep({
      component: 'run-reaper',
      pass: async (isStopping) => {
        seen.push(isStopping());
        await gate.promise;
        seen.push(isStopping());
      },
      onError: vi.fn(),
    });
    let stopped = false;

    sweep.start(1_000);
    const stopping = sweep.stop().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(stopped).toBe(false);

    gate.resolve(undefined);
    await stopping;
    expect(seen).toEqual([false, true]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports a failed pass, keeps going and can still be stopped', async () => {
    const onError = vi.fn();
    const failure = new Error('database is down');
    const sweep = createSweep({
      component: 'run-reaper',
      pass: () => Promise.reject(failure),
      onError,
    });

    sweep.start(1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    await sweep.stop();

    expect(onError.mock.calls).toEqual([[failure], [failure]]);
  });
});
