import { escapeData } from '@caselens/agent';
import {
  READ_PREVIEW_MAX_ROWS,
  type JsonObject,
  type JsonValue,
  type ReadToolResult,
} from '@caselens/contracts';

const MAX_TEXT_CHARS = 1_000;
const MAX_WHOLE_TEXT_CHARS = 4_000;
const MAX_PREVIEW_CHARS = 16_000;
const CUT = '…';

/** Stored from old to new, so the newest rows are the last ones. */
const TIME_ORDERED: ReadonlySet<string> = new Set(['getShipmentEvents', 'getCustomerHistory']);

/**
 * Texts with a limit of their own. A clause over its limit is left out before this, as a rule is
 * never shown cut. The subject can be the customer's own words and stays as stored.
 */
const TEXT_LIMITS: ReadonlyMap<string, number> = new Map([
  ['getCase.customerMessage', MAX_WHOLE_TEXT_CHARS],
  ['getCase.subject', Infinity],
  ['searchPolicy.text', Infinity],
]);

type Described = Pick<ReadToolResult, 'previewPart' | 'cutColumns'>;
export type AgentPreview = Described & Pick<ReadToolResult, 'preview'>;

const isObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function cutText(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const end = limit - CUT.length;
  const splitsPair = (text.codePointAt(end - 1) ?? 0) > 0xffff;
  return text.slice(0, splitsPair ? end - 1 : end) + CUT;
}

function cutTexts(value: JsonValue, limit: number): JsonValue {
  if (typeof value === 'string') return cutText(value, limit);
  if (Array.isArray(value)) return value.map((item) => cutTexts(item, limit));
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, cutTexts(item, limit)]),
  );
}

const cutRow = (toolName: string, row: JsonObject): JsonObject =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      cutTexts(value, TEXT_LIMITS.get(`${toolName}.${key}`) ?? MAX_TEXT_CHARS),
    ]),
  );

const isOverlongClause = (toolName: string, { text }: JsonObject): boolean =>
  toolName === 'searchPolicy' && typeof text === 'string' && text.length > MAX_WHOLE_TEXT_CHARS;

/** Leaves out whole rows, the oldest or else the last, until the model's text fits. */
function withinSize(rows: readonly JsonObject[], newest: boolean): JsonObject[] {
  const kept = [...rows];
  const sizes = kept.map((row) => escapeData(JSON.stringify(row)).length);
  const size = () => 2 + sizes.reduce((sum, length) => sum + length, 0) + sizes.length - 1;
  while (kept.length > 0 && size() > MAX_PREVIEW_CHARS) {
    if (newest) {
      kept.shift();
      sizes.shift();
    } else {
      kept.pop();
      sizes.pop();
    }
  }
  return kept;
}

type Likeness = 'same' | 'cut' | 'other';

/** How a value of a preview relates to the stored one. */
function compare(shown: JsonValue | undefined, stored: JsonValue | undefined): Likeness {
  if (typeof shown === 'string' && typeof stored === 'string') {
    if (shown === stored) return 'same';
    const isCut =
      shown.endsWith(CUT) &&
      stored.length > shown.length &&
      stored.startsWith(shown.slice(0, -CUT.length));
    return isCut ? 'cut' : 'other';
  }
  if (Array.isArray(shown) && Array.isArray(stored)) {
    if (shown.length !== stored.length) return 'other';
    return worst(shown.map((item, index) => compare(item, stored[index])));
  }
  if (isObject(shown) && isObject(stored)) {
    const keys = [...new Set([...Object.keys(shown), ...Object.keys(stored)])];
    return worst(keys.map((key) => compare(shown[key], stored[key])));
  }
  return shown === stored ? 'same' : 'other';
}

function worst(all: readonly Likeness[]): Likeness {
  if (all.includes('other')) return 'other';
  return all.includes('cut') ? 'cut' : 'same';
}

/** The stored rows behind a preview when they follow each other from `start`. */
function rowsFrom(rows: readonly JsonObject[], preview: readonly JsonObject[], start: number) {
  const behind = rows.slice(start, start + preview.length);
  return preview.every((shown, index) => compare(shown, behind[index]) !== 'other') ? behind : null;
}

/** The stored rows behind a preview with gaps, in order. */
function rowsAmong(rows: readonly JsonObject[], preview: readonly JsonObject[]): JsonObject[] {
  let from = 0;
  return preview.flatMap((shown) => {
    const at = rows.findIndex((row, index) => index >= from && compare(shown, row) !== 'other');
    const row = rows[at];
    if (row === undefined) return [];
    from = at + 1;
    return [row];
  });
}

/**
 * Which rows a preview holds and which of its columns were cut, read from the stored rows. So a
 * retry says of a stored preview what is true of it, also when an older version made it.
 */
export function describePreview(
  toolName: string,
  rows: readonly JsonObject[],
  preview: readonly JsonObject[],
): Described {
  if (preview.length === 0) return rows.length === 0 ? { previewPart: 'all' } : {};
  const newest = TIME_ORDERED.has(toolName)
    ? rowsFrom(rows, preview, rows.length - preview.length)
    : null;
  const first = newest === null ? rowsFrom(rows, preview, 0) : null;
  const behind = newest ?? first ?? rowsAmong(rows, preview);
  const cutColumns = [
    ...new Set(
      preview.flatMap((shown, index) =>
        Object.keys(shown).filter((key) => compare(shown[key], behind[index]?.[key]) === 'cut'),
      ),
    ),
  ];
  const part = newest === null ? (first === null ? null : 'first') : 'newest';
  return {
    ...(part === null ? {} : { previewPart: preview.length === rows.length ? 'all' : part }),
    ...(cutColumns.length === 0 ? {} : { cutColumns }),
  };
}

/** What the agent gets of a lookup. The stored rows stay whole. */
export function previewFor(toolName: string, rows: readonly JsonObject[]): AgentPreview {
  const newest = TIME_ORDERED.has(toolName);
  const showable = rows.filter((row) => !isOverlongClause(toolName, row));
  const limited = newest
    ? showable.slice(-READ_PREVIEW_MAX_ROWS)
    : showable.slice(0, READ_PREVIEW_MAX_ROWS);
  const cut = limited.map((row) => cutRow(toolName, row));
  // The case is one row and holds what the customer asked, so it is never left out.
  const preview = toolName === 'getCase' ? cut : withinSize(cut, newest);
  return { preview, ...describePreview(toolName, rows, preview) };
}
