import { newId, type ServerEvent, type SurfaceOrigin } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { AUTHOR_LABELS, authorsBySeq, type Author } from './message-author';

const runId = newId('run');
const view = (origin?: SurfaceOrigin): ServerEvent => ({
  type: 'surface.snapshot',
  payload: {
    rev: 0,
    surface: {
      schemaVersion: 1,
      catalogVersion: '2026.12',
      surfaceId: 'case-view',
      rev: 0,
      root: 'title',
      elements: { title: { id: 'title', type: 'Heading', v: 1, props: { text: 'Case' } } },
      state: {},
    },
    ...(origin === undefined ? {} : { origin }),
  },
});
const started = (id = runId): ServerEvent => ({ type: 'run.started', payload: { runId: id } });
const phase = (name: 'gathering' | 'analyzing' | 'composing'): ServerEvent => ({
  type: 'run.phase',
  payload: { runId, phase: name, label: name },
});
const lookup: ServerEvent = {
  type: 'tool.started',
  payload: { runId, toolCallId: 'call-1', tool: 'getCase' },
};
const text = (words = 'A sentence.', id = runId): ServerEvent => ({
  type: 'text.delta',
  payload: { runId: id, text: words },
});
const interrupted: ServerEvent = {
  type: 'run.error',
  payload: { runId, code: 'interrupted', message: 'Interrupted' },
};
const finished: ServerEvent = {
  type: 'run.finished',
  payload: { runId, status: 'awaiting_user' },
};

const numbered = (events: readonly ServerEvent[]) =>
  events.map((event, index) => ({ seq: index + 1, event }));
const textAuthors = (
  events: readonly ServerEvent[],
  origin?: SurfaceOrigin | null,
): (Author | undefined)[] => {
  const entries = numbered(events);
  const authors = authorsBySeq(entries, origin);
  return entries
    .filter(({ event }) => event.type === 'text.delta')
    .map(({ seq }) => authors.get(seq));
};

describe('who wrote a sentence', () => {
  it.each<[string, readonly ServerEvent[], SurfaceOrigin | null | undefined, Author]>([
    ['a lookup proves the agent', [started(), lookup, text()], null, 'agent'],
    ['the analyzing phase proves the agent', [phase('analyzing'), text()], null, 'agent'],
    ['the composing phase proves the agent', [phase('composing'), text()], null, 'agent'],
    ['a view of the agent proves the agent', [text(), view('agent')], null, 'agent'],
    ['evidence after the sentence counts', [text(), lookup], null, 'agent'],
    [
      'a view made with the model off proves CaseLens',
      [phase('gathering'), text(), view('template_model_off'), finished],
      null,
      'caselens',
    ],
    [
      'the origin of the finished run’s view proves CaseLens after a reload',
      [phase('gathering'), text(), finished],
      'template_model_off',
      'caselens',
    ],
    [
      'the origin of an older view proves nothing while the run works',
      [phase('gathering'), text()],
      'template_model_off',
      'unknown',
    ],
    [
      'a replaced view that was not valid does not hide the agent',
      [lookup, text(), view('template_view_failed')],
      'template_view_failed',
      'agent',
    ],
    ['gathering alone proves nothing', [phase('gathering'), text(), finished], null, 'unknown'],
    ['a view without an origin proves nothing', [text(), view()], undefined, 'unknown'],
  ])('%s', (_case, events, origin, author) => {
    expect(textAuthors(events, origin)).toEqual([author]);
  });

  it('never decides from the words', () => {
    const modelOff =
      'The AI model is switched off on this server, so this view was made from the case facts without it. No analysis or proposed actions are included.';

    expect(textAuthors([lookup, text(modelOff)])).toEqual(['agent']);
    expect(textAuthors([text(modelOff)])).toEqual(['unknown']);
    expect(textAuthors([text('I am the agent.'), view('template_model_off')])).toEqual([
      'caselens',
    ]);
  });

  it('judges each attempt and each run on its own', () => {
    const next = newId('run');

    expect(
      textAuthors([
        started(),
        lookup,
        text(),
        interrupted,
        phase('gathering'),
        text(),
        view('template_model_off'),
        finished,
        started(next),
        text('Again.', next),
      ]),
    ).toEqual(['agent', 'caselens', 'unknown']);
  });

  it('keeps runs apart when the start of one cannot be shown', () => {
    const next = newId('run');

    expect(textAuthors([started(), lookup, text(), text('Again.', next)])).toEqual([
      'agent',
      'unknown',
    ]);
  });

  it('labels an unproven author as a reply', () => {
    expect(AUTHOR_LABELS).toEqual({ agent: 'Agent', caselens: 'CaseLens', unknown: 'Reply' });
  });
});
