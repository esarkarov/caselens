import {
  SCHEMA_VERSION,
  type ServerEvent,
  type Surface,
  type SurfaceOrigin,
} from '@caselens/contracts';
import { createSessionSequencer, createSurfaceStore } from '@caselens/renderer';
import { describe, expect, it } from 'vitest';

import { SURFACE_CAPTIONS } from '@/entities/session/rules';

import { FakeEventSource, events, runId, snapshot } from '../testing/fake-event-source';
import { awaitingUserWord } from '../utils/awaiting-user-word';
import { trackSurfaceOrigin } from './surface-origin';

const view = (text: string, rev = 0): Surface => ({
  schemaVersion: SCHEMA_VERSION,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev,
  root: 'title',
  elements: { title: { id: 'title', type: 'Heading', v: 1, props: { text } } },
  state: {},
});

const AGENT_VIEW = view('By the agent');
const TEMPLATE = view('By CaseLens', 1);

const published = (surface: Surface, origin?: SurfaceOrigin): ServerEvent => ({
  type: 'surface.snapshot',
  payload: { rev: surface.rev, surface, ...(origin === undefined ? {} : { origin }) },
});

function setup() {
  const tracking = trackSurfaceOrigin(createSurfaceStore());
  const sequencer = tracking.follow(createSessionSequencer({ store: tracking.store }));
  const source = new FakeEventSource('after=0');
  return { tracking, sequencer, source };
}

describe('the captions and the run word (R-2)', () => {
  it.each<[SurfaceOrigin, string | null, string]>([
    [
      'agent',
      'Composed by the AI agent. The server checked its form, not its claims.',
      'Ready for you to review',
    ],
    [
      'template_model_off',
      'Made by CaseLens from the case record.',
      'Finished without the AI model',
    ],
    ['template_view_failed', 'Made by CaseLens from the case record.', 'Finished'],
    ['unknown', null, 'Finished'],
  ])('for %s: caption %j, word %j', (origin, caption, word) => {
    expect(SURFACE_CAPTIONS[origin]).toBe(caption);
    expect(awaitingUserWord(origin)).toBe(word);
  });

  it('claims nothing when the API sent no origin or there is no view', () => {
    expect(awaitingUserWord(null)).toBe('Finished');
  });
});

describe('trackSurfaceOrigin', () => {
  it('takes the origin of the view from the snapshot', () => {
    const { tracking, sequencer } = setup();

    sequencer.reset(snapshot(3, 'awaiting_user', { surface: AGENT_VIEW, surfaceOrigin: 'agent' }));

    expect(tracking.get()).toBe('agent');
  });

  it('reads a snapshot from an API without the origin as unknown, never as the agent', () => {
    const { tracking, sequencer } = setup();

    sequencer.reset(snapshot(3, 'awaiting_user', { surface: AGENT_VIEW }));

    expect(tracking.get()).toBe('unknown');
  });

  it('has no origin without a view, and keeps the shown view’s origin when a snapshot has none', () => {
    const { tracking, sequencer } = setup();
    sequencer.reset(snapshot(1, null, { surfaceOrigin: null }));
    expect(tracking.get()).toBeNull();

    sequencer.reset(snapshot(2, 'awaiting_user', { surface: AGENT_VIEW, surfaceOrigin: 'agent' }));
    sequencer.reset(snapshot(3, 'awaiting_user', { surfaceOrigin: null }));
    expect(tracking.get()).toBe('agent');
  });

  it('follows the live view and keeps the origin through a patch', () => {
    const { tracking, sequencer, source } = setup();
    sequencer.reset(snapshot(1, 'composing'));
    sequencer.attach(source, { onProblem: () => undefined });

    source.send(2, published(AGENT_VIEW, 'agent'));
    expect(tracking.get()).toBe('agent');
    source.send(3, {
      type: 'surface.patch',
      payload: {
        rev: 1,
        patch: {
          surfaceId: 'case-view',
          baseRev: 0,
          ops: [{ op: 'setState', path: '/a', value: 1 }],
        },
      },
    });
    expect(tracking.get()).toBe('agent');
    source.send(4, published(TEMPLATE));
    expect(tracking.get()).toBe('unknown');
  });

  it('passes every applied event on to the observer', () => {
    const { sequencer, source } = setup();
    const seen: string[] = [];
    sequencer.reset(snapshot(1, 'composing'));
    sequencer.attach(source, {
      onEvent: (event) => seen.push(event.type),
      onProblem: () => undefined,
    });

    source.send(2, published(AGENT_VIEW, 'agent'));
    source.send(3, events.finished);

    expect(seen).toEqual(['surface.snapshot', 'run.finished']);
  });
});

describe('the run word and the view agree at every change (Q4)', () => {
  /** Records what a reader would see at every moment either store tells it of a change. */
  function watch({ tracking, sequencer }: ReturnType<typeof setup>) {
    const seen: { view: string | null; word: string | null }[] = [];
    const record = () => {
      const surface = tracking.store.get();
      const title = surface?.elements.title?.props.text;
      const run = sequencer.get().run;
      seen.push({
        view: typeof title === 'string' ? title : null,
        word: run?.status === 'awaiting_user' ? awaitingUserWord(tracking.get()) : null,
      });
    };
    tracking.store.subscribe(record);
    tracking.subscribe(record);
    sequencer.subscribe(record);
    return seen;
  }

  const agentViewOnScreen = () => {
    const world = setup();
    world.sequencer.reset(
      snapshot(2, 'composing', { surface: AGENT_VIEW, surfaceOrigin: 'agent' }),
    );
    world.sequencer.attach(world.source, { onProblem: () => undefined });
    return world;
  };

  it('the view first, then the run status', () => {
    const world = agentViewOnScreen();
    const seen = watch(world);

    world.source.send(3, published(TEMPLATE, 'template_model_off'));
    world.source.send(4, events.finished);

    expect(seen.filter(({ view }) => view === 'By CaseLens').map(({ word }) => word)).not.toContain(
      'Ready for you to review',
    );
    expect(seen.at(-1)).toEqual({ view: 'By CaseLens', word: 'Finished without the AI model' });
  });

  it('the run status first, then the view', () => {
    const world = agentViewOnScreen();
    const seen = watch(world);

    world.source.send(3, events.finished);
    expect(seen.at(-1)).toEqual({ view: 'By the agent', word: 'Ready for you to review' });
    world.source.send(4, published(TEMPLATE, 'template_model_off'));

    expect(seen.filter(({ view }) => view === 'By CaseLens').map(({ word }) => word)).not.toContain(
      'Ready for you to review',
    );
    expect(seen.at(-1)).toEqual({ view: 'By CaseLens', word: 'Finished without the AI model' });
  });

  it('the run status first, then a snapshot that brings the template', () => {
    const world = agentViewOnScreen();
    const seen = watch(world);

    world.source.send(3, events.finished);
    world.sequencer.reset(
      snapshot(4, 'awaiting_user', { surface: TEMPLATE, surfaceOrigin: 'template_model_off' }),
    );

    expect(seen.filter(({ view }) => view === 'By CaseLens').map(({ word }) => word)).not.toContain(
      'Ready for you to review',
    );
    expect(seen.at(-1)).toEqual({ view: 'By CaseLens', word: 'Finished without the AI model' });
    expect(world.sequencer.get().run?.id).toBe(runId);
  });
});
