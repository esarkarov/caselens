import { describe, expect, it } from 'vitest';

import {
  EVENT_PAYLOADS,
  LogEntry,
  READ_PREVIEW_MAX_ROWS,
  ReadToolResult,
  SequencedEvent,
  ServerEvent,
  newId,
} from './index';

const finished = (fields: object = {}) => ({
  type: 'tool.finished',
  payload: {
    runId: newId('run'),
    toolCallId: 'c1',
    tool: 'getShipmentEvents',
    ok: true,
    rowCount: 21,
    summary: 'Shipment events: 21 rows',
    ...fields,
  },
});
const result = (fields: object = {}) => ({
  datasetId: newId('dataset'),
  rowCount: 21,
  columns: [{ key: 'at', label: 'At' }],
  preview: [],
  ...fields,
});

describe('what a finished lookup says about the agent’s rows', () => {
  it('keeps both fields in the event, a sequenced event and a log entry', () => {
    const fields = { previewRows: 20, cutColumns: ['note'] };
    const event = finished(fields);

    expect(ServerEvent.parse(event)).toMatchObject({ payload: fields });
    expect(SequencedEvent.parse({ seq: 1, event }).event).toMatchObject({ payload: fields });
    expect(
      LogEntry.parse({ seq: 1, event, createdAt: '2026-12-26T10:00:00.000Z' }).event,
    ).toMatchObject({ payload: fields });
  });

  it('reads an event stored before the fields existed, without inventing them', () => {
    const event = finished();

    expect(ServerEvent.parse(event)).toEqual(event);
  });

  it('is refused by the schema without the fields, so the reader goes out first', () => {
    const older = EVENT_PAYLOADS['tool.finished'].omit({ previewRows: true, cutColumns: true });

    expect(older.safeParse(finished().payload).success).toBe(true);
    expect(older.safeParse(finished({ previewRows: 20 }).payload).success).toBe(false);
    expect(older.safeParse(finished({ cutColumns: ['note'] }).payload).success).toBe(false);
  });

  it.each([
    { previewRows: -1 },
    { previewRows: 1.5 },
    { previewRows: null },
    { cutColumns: [] },
    { cutColumns: [''] },
    { cutColumns: 'note' },
    { cutText: true },
  ])('refuses %j', (fields) => {
    expect(ServerEvent.safeParse(finished(fields)).success).toBe(false);
  });
});

describe('what a lookup tells the model', () => {
  it('holds at most 20 rows', () => {
    expect(READ_PREVIEW_MAX_ROWS).toBe(20);
  });

  it('names the part and the cut columns, both optional', () => {
    for (const fields of [
      {},
      { previewPart: 'all' },
      { previewPart: 'newest', cutColumns: ['note'] },
      { previewPart: 'first' },
    ]) {
      expect(ReadToolResult.safeParse(result(fields)).success).toBe(true);
    }
    for (const fields of [{ previewPart: 'last' }, { cutColumns: [] }, { previewRows: 20 }]) {
      expect(ReadToolResult.safeParse(result(fields)).success).toBe(false);
    }
  });
});
