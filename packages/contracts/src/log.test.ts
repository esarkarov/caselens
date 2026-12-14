import { describe, expect, it } from 'vitest';

import { LogEntry, LogQuery, LogResponse, newId } from './index';

const entry = {
  seq: 1,
  event: { type: 'run.started', payload: { runId: newId('run') } },
  createdAt: '2026-12-14T10:00:00.000Z',
};

describe('LogQuery', () => {
  it('starts at the beginning and reads both values from text', () => {
    expect(LogQuery.parse({})).toEqual({ after: 0, limit: 100 });
    expect(LogQuery.parse({ after: '40', limit: '200' })).toEqual({ after: 40, limit: 200 });
  });

  it.each([
    ['a limit over 200', { limit: '201' }],
    ['a limit of 0', { limit: '0' }],
    ['a negative position', { after: '-1' }],
    ['an empty position', { after: '' }],
    ['a position past int4', { after: '2147483648' }],
    ['an unknown key', { before: '3' }],
  ])('refuses %s', (_label, query) => {
    expect(LogQuery.safeParse(query).success).toBe(false);
  });
});

describe('LogEntry and LogResponse', () => {
  it('is a sequenced event with its time and nothing else', () => {
    expect(LogEntry.parse(entry)).toEqual(entry);
    expect(LogEntry.safeParse({ ...entry, organizationId: 'org_1' }).success).toBe(false);
    expect(LogEntry.safeParse({ ...entry, createdAt: undefined }).success).toBe(false);
    expect(
      LogEntry.safeParse({ ...entry, event: { type: 'model.raw', payload: {} } }).success,
    ).toBe(false);
  });

  it('holds at most 200 entries and the next position', () => {
    const entries = (count: number) =>
      Array.from({ length: count }, (_value, index) => ({ ...entry, seq: index + 1 }));
    expect(LogResponse.safeParse({ entries: entries(200), nextAfter: 200 }).success).toBe(true);
    expect(LogResponse.safeParse({ entries: entries(201), nextAfter: null }).success).toBe(false);
    expect(LogResponse.safeParse({ entries: [], nextAfter: null, total: 0 }).success).toBe(false);
  });
});
