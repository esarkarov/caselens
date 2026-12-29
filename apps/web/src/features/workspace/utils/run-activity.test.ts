import type { ServerEvent } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { runId } from '../testing/fake-event-source';
import { lookupsOf, viewChangeOf } from './run-activity';

const numbered = (list: readonly ServerEvent[]) =>
  list.map((event, index) => ({ seq: index + 1, event }));
const begin = (toolCallId: string, tool: 'getCase' | 'getOrder'): ServerEvent => ({
  type: 'tool.started',
  payload: { runId, toolCallId, tool },
});
const end = (
  toolCallId: string,
  tool: 'getCase' | 'publishSurface' | 'patchSurface',
  ok: boolean,
): ServerEvent => ({
  type: 'tool.finished',
  payload: { runId, toolCallId, tool, ok, summary: '' },
});
const failed: ServerEvent = {
  type: 'run.error',
  payload: { runId, code: 'surface_invalid', message: 'Gave up' },
};

describe('lookupsOf', () => {
  it('says only "Read" when the event has no row count', () => {
    expect(lookupsOf(numbered([end('1', 'getCase', true)]), false)).toEqual([
      { seq: 1, name: 'Case details', result: 'Read', notes: [] },
    ]);
  });

  it('does not call a lookup of a failed attempt "Reading now" while the next one works', () => {
    const list = lookupsOf(numbered([begin('1', 'getCase'), failed, begin('2', 'getOrder')]), true);

    expect(list.map(({ name, result }) => [name, result])).toEqual([
      ['Case details', 'Not read'],
      ['Order', 'Reading now'],
    ]);
  });
});

describe('viewChangeOf', () => {
  it('keeps the last accepted change when a later one was refused', () => {
    const list = [end('1', 'publishSurface', true), end('2', 'patchSurface', false)];

    expect(viewChangeOf(numbered(list))).toBe('The case view was published');
  });
});
