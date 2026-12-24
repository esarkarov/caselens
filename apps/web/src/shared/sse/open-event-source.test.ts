import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeEventSources, openEventSource } from './open-event-source';

class StubEventSource {
  static instances: StubEventSource[] = [];
  readyState = 0;
  closes = 0;

  constructor(readonly url: string) {
    StubEventSource.instances.push(this);
  }

  addEventListener(): void {}
  removeEventListener(): void {}

  close(): void {
    this.readyState = 2;
    this.closes += 1;
  }
}

describe('openEventSource', () => {
  beforeEach(() => {
    StubEventSource.instances = [];
    vi.stubGlobal('EventSource', StubEventSource);
  });

  afterEach(() => {
    closeEventSources();
    vi.unstubAllGlobals();
  });

  it('opens the stream on the same origin', () => {
    openEventSource('/sessions/s/events?after=0');

    expect(StubEventSource.instances.map((source) => source.url)).toEqual([
      '/api/v1/sessions/s/events?after=0',
    ]);
  });

  it('closes every source it opened, once each', () => {
    openEventSource('/sessions/a/events?after=0');
    openEventSource('/sessions/b/events?after=3');

    closeEventSources();
    closeEventSources();

    expect(StubEventSource.instances.map((source) => source.closes)).toEqual([1, 1]);
  });

  it('leaves alone a source that was already closed', () => {
    openEventSource('/sessions/a/events?after=0').close();

    closeEventSources();

    expect(StubEventSource.instances.map((source) => source.closes)).toEqual([1]);
  });
});
