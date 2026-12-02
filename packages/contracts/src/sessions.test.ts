import { describe, expect, it } from 'vitest';

import { ErrorCode, EventStreamQuery, Run, SequencedEvent, StartRunRequest, newId } from './index';

const runId = newId('run');

describe('EventStreamQuery', () => {
  it('reads a decimal cursor and allows it to be absent', () => {
    expect(EventStreamQuery.parse({})).toEqual({});
    expect(EventStreamQuery.parse({ after: '0' })).toEqual({ after: 0 });
    expect(EventStreamQuery.parse({ after: '2147483647' })).toEqual({ after: 2_147_483_647 });
  });

  it.each(['-1', '1.5', '01', '1e3', '0x10', ' 1', '', 'abc', '2147483648', '99999999999'])(
    'rejects the cursor %j',
    (after) => {
      expect(EventStreamQuery.safeParse({ after }).success).toBe(false);
    },
  );

  it('rejects a repeated query parameter', () => {
    expect(EventStreamQuery.safeParse({ after: ['1', '2'] }).success).toBe(false);
  });
});

describe('StartRunRequest', () => {
  const clientMsgId = '8d0c3f4e-9a7e-4f59-9b0e-5d3a1c2b4e6f';

  it('trims the content and requires a uuid client id', () => {
    expect(StartRunRequest.parse({ content: '  why?  ', clientMsgId }).content).toBe('why?');
    expect(StartRunRequest.safeParse({ content: 'why?', clientMsgId: 'abc' }).success).toBe(false);
    expect(StartRunRequest.safeParse({ content: '   ', clientMsgId }).success).toBe(false);
  });

  it('rejects server-owned fields', () => {
    expect(
      StartRunRequest.safeParse({ content: 'why?', clientMsgId, sessionId: newId('session') })
        .success,
    ).toBe(false);
  });
});

describe('Run', () => {
  it('drops budgets, usage and cost from a server run record', () => {
    const parsed = Run.parse({
      id: runId,
      sessionId: newId('session'),
      status: 'awaiting_user',
      phase: 'validating',
      errorCode: null,
      startedAt: '2026-12-02T10:00:00.000Z',
      finishedAt: null,
      budgets: { maxSteps: 1 },
      inputTokens: 5,
      costMicros: 9,
      model: 'fake',
    });

    expect(Object.keys(parsed).sort()).toEqual(
      ['errorCode', 'finishedAt', 'id', 'phase', 'sessionId', 'startedAt', 'status'].sort(),
    );
  });
});

describe('SequencedEvent', () => {
  it('pairs a sequence number with a valid server event', () => {
    const event = { type: 'run.started', payload: { runId } };

    expect(SequencedEvent.safeParse({ seq: 1, event }).success).toBe(true);
    expect(SequencedEvent.safeParse({ seq: -1, event }).success).toBe(false);
    expect(SequencedEvent.safeParse({ seq: 1, event: { type: 'x', payload: {} } }).success).toBe(
      false,
    );
  });
});

describe('ErrorCode', () => {
  it('has a stable code for a refused concurrent stream', () => {
    expect(ErrorCode.safeParse('too_many_requests').success).toBe(true);
  });
});
