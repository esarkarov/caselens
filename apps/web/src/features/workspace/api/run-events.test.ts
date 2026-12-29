import { newId, type ServerEvent } from '@caselens/contracts';
import { createSessionSequencer, createSurfaceStore } from '@caselens/renderer';
import { describe, expect, it } from 'vitest';

import { FakeEventSource, events, runId, snapshot } from '../testing/fake-event-source';
import { lookupName, lookupsOf, viewChangeOf, type Lookup } from '../utils/run-activity';
import { trackRunEvents } from './run-events';

type Tool = Extract<ServerEvent, { type: 'tool.started' }>['payload']['tool'];

const numbered = (list: readonly ServerEvent[]) =>
  list.map((event, index) => ({ seq: index + 1, event }));
const begin = (toolCallId: string, tool: Tool): ServerEvent => ({
  type: 'tool.started',
  payload: { runId, toolCallId, tool },
});
type Seen = Pick<
  Extract<ServerEvent, { type: 'tool.finished' }>['payload'],
  'previewRows' | 'cutColumns'
>;
const end = (
  toolCallId: string,
  tool: Tool,
  ok: boolean,
  rowCount?: number,
  seen: Seen = {},
): ServerEvent => ({
  type: 'tool.finished',
  payload: {
    runId,
    toolCallId,
    tool,
    ok,
    summary: 'tool_error',
    ...(rowCount === undefined ? {} : { rowCount }),
    ...seen,
  },
});

describe('lookupName', () => {
  it.each([
    ['getCase', 'Case details'],
    ['getOrder', 'Order'],
    ['getShipmentEvents', 'Shipment events'],
    ['getCustomerHistory', 'Customer history'],
    ['searchPolicy', 'Policy clauses'],
    ['getWarehouseStock', 'Another lookup'],
    ['toString', 'Another lookup'],
  ])('%s is "%s"', (tool, name) => {
    expect(lookupName(tool)).toBe(name);
  });
});

/** The notes as the pane reads them out, or null without any. */
const noteOf = (lookup: Lookup | undefined): string | null =>
  lookup === undefined || lookup.notes.length === 0
    ? null
    : lookup.notes.map(({ text }) => text).join('. ');

describe('lookupsOf', () => {
  it('lists what was read with its rows, and a failed or refused lookup as not read', () => {
    const list = lookupsOf(
      numbered([
        begin('1', 'getCase'),
        end('1', 'getCase', true, 1),
        begin('2', 'getShipmentEvents'),
        end('2', 'getShipmentEvents', true, 7),
        begin('3', 'getOrder'),
        end('3', 'getOrder', false),
        begin('4', 'searchPolicy'),
        end('4', 'searchPolicy', true, 5),
      ]),
      false,
    );

    expect(list.map((lookup) => [lookup.name, lookup.result, noteOf(lookup)])).toEqual([
      ['Case details', '1 row', null],
      ['Shipment events', '7 rows', 'The agent saw the first 5'],
      ['Order', 'Not read', null],
      ['Policy clauses', '5 rows', null],
    ]);
  });

  const MESSAGE_CUT = "The customer's message was cut. The agent did not read all of it";

  it.each<[string, Tool, number, Seen, string | null]>([
    ['every scan', 'getShipmentEvents', 7, { previewRows: 7 }, null],
    [
      'the newest scans',
      'getShipmentEvents',
      21,
      { previewRows: 20 },
      'The agent saw the newest 20',
    ],
    [
      'the newest history',
      'getCustomerHistory',
      9,
      { previewRows: 3 },
      'The agent saw the newest 3',
    ],
    [
      'some clauses, whichever they are',
      'searchPolicy',
      3,
      { previewRows: 2 },
      'The agent saw 2 of the 3 rows',
    ],
    ['no row', 'getOrder', 1, { previewRows: 0 }, 'The agent saw none of it'],
    ['no row of several', 'searchPolicy', 2, { previewRows: 0 }, 'The agent saw none of them'],
    [
      'a cut message',
      'getCase',
      1,
      { previewRows: 1, cutColumns: ['customerMessage'] },
      MESSAGE_CUT,
    ],
    [
      'a cut message and another cut text',
      'getCase',
      1,
      { previewRows: 1, cutColumns: ['customerName', 'customerMessage'] },
      `${MESSAGE_CUT}. Other long text was cut too`,
    ],
    [
      'a cut subject',
      'getCase',
      1,
      { previewRows: 1, cutColumns: ['subject'] },
      'The case subject was cut. The agent did not read all of it',
    ],
    [
      'a cut subject and a cut message',
      'getCase',
      1,
      { previewRows: 1, cutColumns: ['subject', 'customerMessage'] },
      "The customer's message and the case subject were cut. The agent did not read all of them",
    ],
    [
      'a cut subject and another cut text',
      'getCase',
      1,
      { previewRows: 1, cutColumns: ['subject', 'customerName'] },
      'The case subject was cut. The agent did not read all of it. Other long text was cut too',
    ],
    [
      'another cut text of the case',
      'getCase',
      1,
      { previewRows: 1, cutColumns: ['customerName'] },
      'Long text was cut',
    ],
    [
      'left-out rows and a cut text',
      'getShipmentEvents',
      21,
      { previewRows: 16, cutColumns: ['note'] },
      'The agent saw the newest 16. Long text was cut',
    ],
    ['an older run with more than 5 rows', 'getOrder', 6, {}, 'The agent saw the first 5'],
    ['an older run with 20 rows', 'getShipmentEvents', 20, {}, 'The agent saw the first 5'],
    ['an older run with 5 rows', 'getShipmentEvents', 5, {}, null],
  ])('says what the agent saw: %s', (_case, tool, rows, seen, note) => {
    const [read] = lookupsOf(numbered([end('1', tool, true, rows, seen)]), false);

    expect(noteOf(read)).toBe(note);
  });

  it('marks only the words of the customer that were cut', () => {
    const cutColumns = ['customerName', 'customerMessage'];
    const [read] = lookupsOf(
      numbered([end('1', 'getCase', true, 1, { previewRows: 0, cutColumns })]),
      false,
    );

    expect(read?.notes).toEqual([
      { text: 'The agent saw none of it', mustLook: false },
      { text: MESSAGE_CUT, mustLook: true },
      { text: 'Other long text was cut too', mustLook: false },
    ]);
  });

  it('does not count publishing a view as a lookup', () => {
    expect(
      lookupsOf(numbered([begin('1', 'publishSurface'), end('1', 'publishSurface', true)]), false),
    ).toEqual([]);
  });

  it('says a lookup without an answer is being read only while the run works', () => {
    const open = numbered([begin('1', 'getCase')]);

    expect(lookupsOf(open, true)[0]?.result).toBe('Reading now');
    expect(lookupsOf(open, false)[0]?.result).toBe('Not read');
  });

  it('keeps both calls when a retried run numbers its calls again', () => {
    const list = lookupsOf(
      numbered([begin('1', 'getCase'), begin('1', 'getCase'), end('1', 'getCase', true, 1)]),
      true,
    );

    expect(list.map(({ result }) => result)).toEqual(['Reading now', '1 row']);
  });
});

describe('viewChangeOf', () => {
  it.each<[string, readonly ServerEvent[], string | null]>([
    ['nothing', [], null],
    ['a refused view', [end('1', 'publishSurface', false)], null],
    ['a view', [end('1', 'publishSurface', true)], 'The case view was published'],
    [
      'a later change',
      [end('1', 'publishSurface', true), end('2', 'patchSurface', true)],
      'The case view was updated',
    ],
  ])('%s', (_case, list, words) => {
    expect(viewChangeOf(numbered(list))).toBe(words);
  });
});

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
