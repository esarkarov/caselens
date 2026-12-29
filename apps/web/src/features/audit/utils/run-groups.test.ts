import { newId, type LogEntry, type Message, type ServerEvent } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { approvedRefund, at } from '../testing/fake-case';
import { buildTimeline } from './case-timeline';
import { groupByRun } from './run-groups';

const logOf = (...events: readonly ServerEvent[]) =>
  events.map((event, index): LogEntry => ({ seq: index + 1, createdAt: at(index), event }));

const asked = (runId: string, content: string): Message => ({
  id: newId('message'),
  runId,
  role: 'user',
  content,
  createdAt: at(0),
});

const groupsOf = (entries: readonly LogEntry[], messages: readonly Message[] = []) =>
  groupByRun(buildTimeline({ entries, complete: true, audit: [], actions: [] }), entries, messages);

const started = (runId: string): ServerEvent => ({ type: 'run.started', payload: { runId } });
const gathering = (runId: string): ServerEvent => ({
  type: 'run.phase',
  payload: { runId, phase: 'gathering', label: 'x' },
});
const finished = (runId: string, status: 'awaiting_user' | 'completed'): ServerEvent => ({
  type: 'run.finished',
  payload: { runId, status },
});

describe('groupByRun', () => {
  const first = newId('run');
  const second = newId('run');

  it('puts the steps of one run under it, with what a person did after it', () => {
    const { entries, audit, actions } = approvedRefund();
    const steps = buildTimeline({ entries, complete: true, audit, actions });
    const groups = groupByRun(steps, entries, []);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      name: 'Run 1',
      question: null,
      result: 'Ready for a person to review',
    });
    expect(groups[0]?.steps).toEqual(steps);
  });

  it('gives two runs their own steps, question and result', () => {
    const groups = groupsOf(
      logOf(
        started(first),
        finished(first, 'awaiting_user'),
        started(second),
        gathering(second),
        finished(second, 'completed'),
      ),
      [asked(second, 'And the lamp?'), asked(first, 'What happened to ORD-91C0D4?')],
    );

    expect(groups.map(({ steps, ...group }) => ({ ...group, steps: steps.length }))).toEqual([
      {
        runId: first,
        name: 'Run 1',
        steps: 2,
        question: 'What happened to ORD-91C0D4?',
        result: 'Ready for a person to review',
      },
      { runId: second, name: 'Run 2', steps: 3, question: 'And the lamp?', result: 'Completed' },
    ]);
  });

  it('has no group without a step, and names what came before any run', () => {
    expect(groupsOf([])).toEqual([]);

    const groups = groupsOf(logOf(finished(first, 'completed'), started(second)));
    expect(groups.map(({ name, question, result }) => [name, question, result])).toEqual([
      ['Before the first run', null, null],
      ['Run 1', null, null],
    ]);
  });

  it('takes the last end of a run that was retried', () => {
    const interrupted: ServerEvent = {
      type: 'run.error',
      payload: { runId: first, code: 'interrupted', message: 'x' },
    };

    expect(groupsOf(logOf(started(first), interrupted))[0]?.result).toMatch(/^Not finished: /);
    expect(groupsOf(logOf(started(first), interrupted, gathering(first)))[0]?.result).toBeNull();
    expect(
      groupsOf(logOf(started(first), { type: 'run.cancelled', payload: { runId: first } }))[0]
        ?.result,
    ).toBe('Cancelled');
  });
});
