import { newId, type ServerEvent } from '@caselens/contracts';
import { createSessionSequencer, createSurfaceStore } from '@caselens/renderer';
import { describe, expect, it } from 'vitest';

import { FakeEventSource, events, snapshot } from '../testing/fake-event-source';
import { trackRunEvents } from './run-events';

const numbered = (list: readonly ServerEvent[]) =>
  list.map((event, index) => ({ seq: index + 1, event }));

describe('trackRunEvents', () => {
  function setup() {
    const tracking = trackRunEvents();
    const sequencer = tracking.follow(createSessionSequencer({ store: createSurfaceStore() }));
    return { tracking, sequencer, source: new FakeEventSource('/events') };
  }

  it('starts from the snapshot and adds what the stream applies, once each', () => {
    const { tracking, sequencer, source } = setup();
    sequencer.reset(
      snapshot(2, 'gathering', { activity: numbered([events.started, events.phase]) }),
    );
    sequencer.attach(source, { onProblem: () => undefined });

    source.send(2, events.phase);
    source.send(3, events.text);

    expect(tracking.get().map(({ seq }) => seq)).toEqual([1, 2, 3]);
  });

  it('holds the latest run only', () => {
    const { tracking, sequencer, source } = setup();
    const next = newId('run');
    sequencer.reset(snapshot(1, 'gathering', { activity: numbered([events.started]) }));
    sequencer.attach(source, { onProblem: () => undefined });

    source.send(2, events.finished);
    source.send(3, { type: 'run.started', payload: { runId: next } });

    expect(tracking.get().map(({ seq }) => seq)).toEqual([3]);
  });

  it('is empty without a run', () => {
    const { tracking, sequencer } = setup();
    sequencer.reset(snapshot(1));

    expect(tracking.get()).toEqual([]);
  });

  it('tells its subscribers', () => {
    const { tracking, sequencer } = setup();
    let told = 0;
    const stop = tracking.subscribe(() => {
      told += 1;
    });
    sequencer.reset(snapshot(1, 'gathering', { activity: numbered([events.started]) }));
    stop();
    sequencer.reset(snapshot(2, 'gathering'));

    expect(told).toBe(1);
  });
});
