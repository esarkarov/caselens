import { escapeData } from '@caselens/agent';
import { ReadToolResult, newId, type JsonObject } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { describePreview, previewFor } from './agent-preview';

const scans = (count: number, note = ''): JsonObject[] =>
  Array.from({ length: count }, (_value, index) => ({ at: index + 1, note }));
const numbers = (preview: readonly JsonObject[], key = 'at') => preview.map((row) => row[key]);
const sizeOf = (preview: readonly JsonObject[]) => escapeData(JSON.stringify(preview)).length;
const noteFor = (rows: JsonObject[], tool = 'getShipmentEvents') =>
  previewFor(tool, rows).preview[0]?.note;

describe('which rows the agent gets', () => {
  it.each([
    [0, 0, 'all'],
    [5, 5, 'all'],
    [7, 7, 'all'],
    [19, 19, 'all'],
    [20, 20, 'all'],
    [21, 20, 'newest'],
  ])('of %i scans in time order: %i, %s', (stored, shown, part) => {
    const { preview, previewPart, cutColumns } = previewFor('getShipmentEvents', scans(stored));

    expect(preview).toHaveLength(shown);
    expect(previewPart).toBe(part);
    expect(cutColumns).toBeUndefined();
  });

  it('gives the newest 20 of 21, still from old to new', () => {
    const { preview } = previewFor('getCustomerHistory', scans(21));

    expect(numbers(preview)).toEqual(Array.from({ length: 20 }, (_value, index) => index + 2));
  });

  it('gives the first 20 of 21 where the lookup has no time order', () => {
    const { preview, previewPart } = previewFor('searchPolicy', scans(21));

    expect(numbers(preview)).toEqual(Array.from({ length: 20 }, (_value, index) => index + 1));
    expect(previewPart).toBe('first');
  });

  it('keeps the stored order of rows with the same time', () => {
    const rows = Array.from({ length: 21 }, (_value, index) => ({ at: 'same', ref: index }));

    expect(numbers(previewFor('getCustomerHistory', rows).preview, 'ref')).toEqual(
      Array.from({ length: 20 }, (_value, index) => index + 1),
    );
  });

  it('gives a result that fits the contract', () => {
    const rows = scans(21, 'x'.repeat(1_001));
    const result = {
      datasetId: newId('dataset'),
      rowCount: rows.length,
      columns: [{ key: 'at', label: 'At' }],
      ...previewFor('getShipmentEvents', rows),
    };

    expect(ReadToolResult.parse(result)).toEqual(result);
  });
});

describe('the length of one text', () => {
  it.each([999, 1_000])('keeps %i characters whole', (length) => {
    const rows = [{ note: 'x'.repeat(length) }];

    expect(previewFor('getShipmentEvents', rows)).toEqual({ preview: rows, previewPart: 'all' });
  });

  it('cuts 1,001 characters to 1,000 with "…", names the column and leaves the row as it was', () => {
    const rows = [{ at: 'now', note: 'x'.repeat(1_001) }];

    expect(previewFor('getShipmentEvents', rows)).toEqual({
      preview: [{ at: 'now', note: `${'x'.repeat(999)}…` }],
      previewPart: 'all',
      cutColumns: ['note'],
    });
    expect(rows[0]?.note).toHaveLength(1_001);
  });

  it('never cuts inside a surrogate pair', () => {
    expect(noteFor([{ note: `${'x'.repeat(998)}😀${'y'.repeat(10)}` }])).toBe(
      `${'x'.repeat(998)}…`,
    );
    expect(noteFor([{ note: `${'x'.repeat(997)}😀${'y'.repeat(10)}` }])).toBe(
      `${'x'.repeat(997)}😀…`,
    );
  });

  it('cuts a text inside a list and names the column that holds the list', () => {
    const rows = [{ items: [{ description: 'd'.repeat(1_001), quantity: 2 }] }];

    expect(previewFor('getOrder', rows)).toEqual({
      preview: [{ items: [{ description: `${'d'.repeat(999)}…`, quantity: 2 }] }],
      previewPart: 'all',
      cutColumns: ['items'],
    });
  });

  it('does not take a text that ends in "…" by itself for a cut one', () => {
    const rows = [{ note: `${'x'.repeat(999)}…` }];

    expect(previewFor('getShipmentEvents', rows).cutColumns).toBeUndefined();
  });
});

describe('the customer’s message', () => {
  const caseRow = (customerMessage: string) => [{ externalRef: 'HG-1', customerMessage }];

  it.each([1_001, 3_999, 4_000])('stays whole at %i characters', (length) => {
    const rows = caseRow('m'.repeat(length));

    expect(previewFor('getCase', rows)).toEqual({ preview: rows, previewPart: 'all' });
  });

  it('is cut to 4,000 characters at 4,001, and says so', () => {
    expect(previewFor('getCase', caseRow('m'.repeat(4_001)))).toEqual({
      preview: caseRow(`${'m'.repeat(3_999)}…`),
      previewPart: 'all',
      cutColumns: ['customerMessage'],
    });
  });

  it('keeps its row when the row alone passes the limit of a preview', () => {
    const message = '<'.repeat(4_000);
    const { preview, previewPart, cutColumns } = previewFor('getCase', caseRow(message));

    expect(sizeOf(preview)).toBeGreaterThan(16_000);
    expect(preview).toEqual(caseRow(message));
    expect(previewPart).toBe('all');
    expect(cutColumns).toBeUndefined();
  });
});

describe('the subject of the case', () => {
  const caseRow = (subject: string, customerMessage = 'Hello') => [{ subject, customerMessage }];

  it.each([1_500, 3_999, 4_000])('stays whole at %i characters', (length) => {
    const rows = caseRow('s'.repeat(length));

    expect(previewFor('getCase', rows)).toEqual({ preview: rows, previewPart: 'all' });
  });

  it('is cut to 4,000 characters at 4,001, says so and leaves the row as it was', () => {
    const rows = caseRow('s'.repeat(4_001));

    expect(previewFor('getCase', rows)).toEqual({
      preview: caseRow(`${'s'.repeat(3_999)}…`),
      previewPart: 'all',
      cutColumns: ['subject'],
    });
    expect(rows[0]?.subject).toHaveLength(4_001);
  });

  it('is cut beside a cut message, and the row is kept when it passes the limit of a preview', () => {
    const { preview, cutColumns } = previewFor(
      'getCase',
      caseRow('<'.repeat(4_001), '<'.repeat(4_001)),
    );

    expect(sizeOf(preview)).toBeGreaterThan(16_000);
    expect(preview).toEqual(caseRow(`${'<'.repeat(3_999)}…`, `${'<'.repeat(3_999)}…`));
    expect(cutColumns).toEqual(['subject', 'customerMessage']);
  });
});

describe('a policy clause', () => {
  const clause = (key: string, length: number) => ({ clauseKey: key, text: 'c'.repeat(length) });

  it.each([1_001, 3_999, 4_000])('is shown whole at %i characters', (length) => {
    const rows = [clause('A', length)];

    expect(previewFor('searchPolicy', rows)).toEqual({ preview: rows, previewPart: 'all' });
  });

  it('is left out as a whole row at 4,001 characters, never cut', () => {
    const { preview, previewPart, cutColumns } = previewFor('searchPolicy', [
      clause('A', 10),
      clause('B', 4_001),
      clause('C', 10),
    ]);

    expect(numbers(preview, 'clauseKey')).toEqual(['A', 'C']);
    expect(previewPart).toBeUndefined();
    expect(cutColumns).toBeUndefined();
  });
});

describe('the size of a preview', () => {
  /** Rows that make a preview of exactly `size` characters, as the model receives it. */
  const rowsOfSize = (size: number, count: number): JsonObject[] => {
    const rows = scans(count, 'n'.repeat(900));
    const missing = size - sizeOf(rows);
    const last = rows.at(-1);
    if (last !== undefined) last.extra = 'e'.repeat(missing - ',"extra":""'.length);
    return rows;
  };

  it.each([15_999, 16_000])('keeps every row at %i characters', (size) => {
    const rows = rowsOfSize(size, 17);
    expect(sizeOf(rows)).toBe(size);

    expect(previewFor('getShipmentEvents', rows).preview).toEqual(rows);
  });

  it('leaves out the oldest scan at 16,001 characters', () => {
    const rows = rowsOfSize(16_001, 17);
    expect(sizeOf(rows)).toBe(16_001);

    const { preview, previewPart } = previewFor('getShipmentEvents', rows);

    expect(preview).toEqual(rows.slice(1));
    expect(previewPart).toBe('newest');
  });

  it('leaves out the last row where the lookup has no time order', () => {
    const rows = rowsOfSize(16_001, 17);

    const { preview, previewPart } = previewFor('searchPolicy', rows);

    expect(preview).toEqual(rows.slice(0, -1));
    expect(previewPart).toBe('first');
  });

  it('counts the characters that the markers of untrusted data add', () => {
    const rows = scans(10, '<'.repeat(900));

    const { preview } = previewFor('getShipmentEvents', rows);

    expect(JSON.stringify(rows).length).toBeLessThan(16_000);
    expect(numbers(preview)).toEqual([7, 8, 9, 10]);
    expect(sizeOf(preview)).toBeLessThanOrEqual(16_000);
  });

  it('gives no row when the newest one alone is too long', () => {
    const items = Array.from({ length: 20 }, () => 'i'.repeat(1_000));

    expect(previewFor('getOrder', [{ items }])).toEqual({ preview: [] });
  });
});

describe('a preview that was stored earlier', () => {
  it('is described from the stored rows, also when it was made as the first 5', () => {
    const rows = scans(7);

    expect(describePreview('getShipmentEvents', rows, rows.slice(0, 5))).toEqual({
      previewPart: 'first',
    });
    expect(describePreview('getCase', rows.slice(0, 1), rows.slice(0, 1))).toEqual({
      previewPart: 'all',
    });
  });

  it.each(['getShipmentEvents', 'searchPolicy'])('is described as when it was made: %s', (tool) => {
    const rows = scans(21, 'x'.repeat(1_001));
    const { preview, ...described } = previewFor(tool, rows);

    expect(described.cutColumns).toEqual(['note']);
    expect(describePreview(tool, rows, preview)).toEqual(described);
  });
});
