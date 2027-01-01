import type * as defs from '@caselens/catalog';
import { Money, type DatasetRow, type JsonValue } from '@caselens/contracts';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { useHost } from '../context';
import { formatCell, formatDateTime, formatNumber, type CellKind } from '../format';
import type { NodeProps, PropsOf } from '../registry';
import { Authored } from './authorship';
import { LoadingButton } from './loading-button';
import { useOrder } from './order-record';
import { Line, Shape } from './skeleton';
import { BOX, BUTTON, FOCUS_RING, TONE_BADGE, cx } from './styles';
import {
  TimeScale,
  describePromise,
  inOrder,
  momentOf,
  momentsForScale,
  promiseOf,
} from './time-scale';
import { unbroken } from './unbroken';
import { useAsync } from './use-async';
import { useReadOnlyHost } from './use-read-only-host';

type SortDirection = 'ascending' | 'descending';

const field = (row: DatasetRow, key: string): JsonValue | undefined =>
  Object.hasOwn(row.row, key) ? row.row[key] : undefined;

function sortKey(value: JsonValue | undefined): number | string | null {
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'boolean') return Number(value);
  const money = Money.safeParse(value);
  return money.success ? money.data.amountMinor : null;
}

function compareValues(a: JsonValue | undefined, b: JsonValue | undefined): number {
  const left = sortKey(a);
  const right = sortKey(b);
  if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  return String(left).localeCompare(String(right), 'en-US', { numeric: true });
}

function SkeletonRows({ columns, rows }: Readonly<{ columns: number; rows: number }>) {
  return (
    <>
      {Array.from({ length: rows }, (_row, row) => (
        <tr key={row} aria-hidden="true" className="border-t border-line">
          {Array.from({ length: columns }, (_cell, index) => (
            <td key={index} className="px-3 py-2">
              <Shape>
                <Line className={(row + index) % 2 === 0 ? 'w-4/5' : 'w-3/5'} />
              </Shape>
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** Before the first page nobody knows how many rows there are. */
const FIRST_ROWS = 3;

function Cell({ kind, value }: { readonly kind: CellKind; readonly value: JsonValue | undefined }) {
  const text = formatCell(kind, value);
  if (kind === 'badge' && text !== '—') {
    return (
      <span
        className={cx(
          'inline-flex items-center rounded-full border px-2 py-0.5 text-label font-medium',
          TONE_BADGE.neutral,
        )}
      >
        {unbroken(text)}
      </span>
    );
  }
  if (kind === 'datetime') return <span className="whitespace-nowrap">{text}</span>;
  return <>{unbroken(text)}</>;
}

/** The padding at the sides of the table's region in pixels; it holds the focus ring. */
const RING_SPACE = 6;

/**
 * Chrome leaves a focused button cut off when a part of it can be seen already. Only for the
 * keyboard: a table that moves under the mouse would lose the click.
 */
function showWhole(button: HTMLElement, region: HTMLElement | null) {
  if (region === null || !button.matches(':focus-visible')) return;
  const frame = region.getBoundingClientRect();
  const own = button.getBoundingClientRect();
  const before = own.left - RING_SPACE - frame.left;
  const after = own.right + RING_SPACE - frame.right;
  if (before < 0) region.scrollLeft += before;
  else if (after > 0) region.scrollLeft += after;
}

interface Paging {
  readonly datasetId: string;
  readonly cursors: readonly (string | null)[];
  /** The button that asked for this page, and how many rows the page before it had. */
  readonly turned: { readonly to: 'previous' | 'next'; readonly rows: number } | null;
}

export function DataTable({ props, emit }: NodeProps<PropsOf<typeof defs.DataTable>>) {
  const { loadDatasetPage } = useHost();
  const radioName = useId();
  const region = useRef<HTMLDivElement>(null);
  const [paging, setPaging] = useState<Paging>({
    datasetId: props.datasetId,
    cursors: [null],
    turned: null,
  });
  const { cursors, turned } =
    paging.datasetId === props.datasetId ? paging : { cursors: [null], turned: null };
  const cursor = cursors.at(-1) ?? null;
  const [sort, setSort] = useState<{ key: string; direction: SortDirection } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  const load = useCallback(
    () => loadDatasetPage(props.datasetId, cursor, props.pageSize),
    [loadDatasetPage, props.datasetId, cursor, props.pageSize],
  );
  const page = useAsync(load);

  const columnCount = props.columns.length + (props.selectable ? 1 : 0);
  const rows =
    page.status === 'success'
      ? sort === null
        ? page.value.items
        : [...page.value.items].sort((a, b) => {
            const order = compareValues(field(a, sort.key), field(b, sort.key));
            return sort.direction === 'ascending' ? order : -order;
          })
      : [];

  const turning = page.status === 'loading' ? (turned?.to ?? null) : null;

  const goTo = (to: 'previous' | 'next', nextCursors: readonly (string | null)[]) => {
    setPaging({
      datasetId: props.datasetId,
      cursors: nextCursors,
      turned: { to, rows: Math.max(rows.length, 1) },
    });
    emit('page', { cursor: nextCursors.at(-1) ?? null });
  };

  const toggleSort = (key: string) => {
    const direction: SortDirection =
      sort?.key === key && sort.direction === 'ascending' ? 'descending' : 'ascending';
    setSort({ key, direction });
    emit('sort', { key, direction });
  };

  const nextCursor = page.status === 'success' ? page.value.nextCursor : null;
  const firstRow = page.status === 'success' ? page.value.items[0]?.idx : undefined;
  const lastRow = page.status === 'success' ? page.value.items.at(-1)?.idx : undefined;

  return (
    <Authored author="record" className="gap-2">
      <div
        ref={region}
        role="region"
        aria-label={props.caption}
        tabIndex={0}
        className={cx('-mx-1.5 scroll-px-1.5 overflow-x-auto px-1.5', FOCUS_RING)}
      >
        <table className="w-full border-collapse text-left text-body [&_td:first-child]:pl-0 [&_th:first-child]:pl-0">
          <caption className="pb-1 text-left text-passage-heading text-ink">
            {unbroken(props.caption)}
          </caption>
          <thead>
            <tr>
              {props.selectable && (
                <th scope="col" className="w-12 px-3 py-2">
                  <span className="sr-only">Select</span>
                </th>
              )}
              {props.columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={sort?.key === column.key ? sort.direction : undefined}
                  className="px-3 py-2 text-label font-semibold text-ink2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      toggleSort(column.key);
                    }}
                    onFocus={(event) => {
                      showWhole(event.currentTarget, region.current);
                    }}
                    className={cx('inline-flex min-h-6 items-center gap-1', FOCUS_RING)}
                  >
                    {unbroken(column.label)}
                    <span aria-hidden="true">
                      {sort?.key === column.key
                        ? sort.direction === 'ascending'
                          ? '▲'
                          : '▼'
                        : '↕'}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody aria-busy={page.status === 'loading'}>
            {page.status === 'loading' && (
              <SkeletonRows
                columns={columnCount}
                rows={turned?.rows ?? Math.min(FIRST_ROWS, props.pageSize)}
              />
            )}
            {page.status === 'error' && (
              <tr>
                <td colSpan={columnCount} className="px-3 py-3 text-bad">
                  The rows could not be loaded.
                </td>
              </tr>
            )}
            {page.status === 'success' && rows.length === 0 && (
              <tr>
                <td colSpan={columnCount} className="px-3 py-3 text-ink2">
                  No rows to show.
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.idx} className="border-t border-line">
                {props.selectable && (
                  <td className="px-3 py-2">
                    <input
                      type="radio"
                      name={radioName}
                      aria-label={`Select row ${String(row.idx + 1)}`}
                      checked={selected === row.idx}
                      onChange={() => {
                        setSelected(row.idx);
                        emit('rowSelect', { idx: row.idx });
                      }}
                      className={FOCUS_RING}
                    />
                  </td>
                )}
                {props.columns.map((column) => (
                  <td
                    key={column.key}
                    className={cx(
                      'px-3 py-2 text-ink',
                      (column.kind === 'number' || column.kind === 'money') && 'text-right',
                    )}
                  >
                    <Cell kind={column.kind} value={field(row, column.key)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-label text-ink2">
        <p aria-live="polite" className="min-h-lh">
          {page.status === 'success' && firstRow !== undefined && lastRow !== undefined
            ? `Rows ${formatNumber(firstRow + 1)}–${formatNumber(lastRow + 1)} of ${formatNumber(page.value.rowCount)}`
            : ''}
        </p>
        {(cursors.length > 1 || nextCursor !== null || turning !== null) && (
          <div className="flex gap-2">
            <LoadingButton
              label="Previous page"
              loading={turning === 'previous'}
              disabled={turning === 'next' || (turning === null && cursors.length <= 1)}
              onClick={() => {
                goTo('previous', cursors.slice(0, -1));
              }}
            />
            <LoadingButton
              label="Next page"
              loading={turning === 'next'}
              disabled={turning === 'previous' || (turning === null && nextCursor === null)}
              onClick={() => {
                if (nextCursor !== null) goTo('next', [...cursors, nextCursor]);
              }}
            />
          </div>
        )}
      </div>
    </Authored>
  );
}

interface TimelineState {
  readonly key: string;
  readonly items: readonly DatasetRow[];
  readonly nextCursor: string | null;
  readonly status: 'idle' | 'loading' | 'error';
}

/** All entries show up to this many; with more, only the outer ones until a person asks. */
const MOST_ROWS = 8;
const OUTER_ROWS = 3;

/**
 * Entries that follow each other in time are shown in the direction the view asks for. When a time
 * is missing or invalid, or the entries jump in time, the order of the data stays.
 */
function inTimeOrder(
  rows: readonly DatasetRow[],
  timeField: string,
  order: 'asc' | 'desc',
): readonly DatasetRow[] {
  const timed = rows.flatMap((row) => {
    const moment = momentOf(field(row, timeField));
    return moment === null ? [] : [{ row, moment }];
  });
  if (timed.length < rows.length || !inOrder(timed.map(({ moment }) => moment))) return rows;
  return timed
    .sort((a, b) => (order === 'asc' ? a.moment - b.moment : b.moment - a.moment))
    .map(({ row }) => row);
}

function EntryTime({ value }: { readonly value: JsonValue | undefined }) {
  const className = 'text-detail text-muted @min-[440px]/surface:min-w-40';
  if (typeof value !== 'string') return <span className={className}>Time unknown</span>;
  if (momentOf(value) === null) return <span className={className}>{unbroken(value)}</span>;
  return (
    <time dateTime={value} className={cx(className, 'whitespace-nowrap')}>
      {formatDateTime(value) ?? value}
    </time>
  );
}

/** The strip with its dates, and a row per entry. */
const EntriesSkeleton = ({ rows }: Readonly<{ rows: number }>) => (
  <Shape>
    <span className="mb-3 flex h-16 items-center">
      <Line />
    </span>
    <span className="flex flex-col gap-1.5">
      {Array.from({ length: rows }, (_row, at) => (
        <span key={at} className="flex flex-wrap items-baseline gap-x-3">
          <Line className="w-45" />
          <Line className={at % 2 === 0 ? 'w-2/5' : 'w-1/3'} />
        </span>
      ))}
    </span>
  </Shape>
);

export function Timeline({ props, emit }: NodeProps<PropsOf<typeof defs.Timeline>>) {
  const { loadDatasetPage } = useHost();
  const order = useOrder(props.orderDatasetId);
  const headingId = useId();
  const key = `${props.datasetId}:${String(props.pageSize)}`;
  const [state, setState] = useState<TimelineState | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [readOnly, foldRef] = useReadOnlyHost();

  const fetchPage = useCallback(
    (cursor: string | null, previous: readonly DatasetRow[]) =>
      loadDatasetPage(props.datasetId, cursor, props.pageSize).then(
        (page): TimelineState => ({
          key,
          items: [...previous, ...page.items],
          nextCursor: page.nextCursor,
          status: 'idle',
        }),
        (): TimelineState => ({ key, items: previous, nextCursor: cursor, status: 'error' }),
      ),
    [loadDatasetPage, props.datasetId, props.pageSize, key],
  );

  useEffect(() => {
    let active = true;
    void fetchPage(null, []).then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [fetchPage]);

  const current = state?.key === key ? state : null;
  const status = current?.status ?? 'loading';
  const items = inTimeOrder(current?.items ?? [], props.timeField, props.order);
  const whole = status === 'idle' && current?.nextCursor === null;
  const scale = whole ? momentsForScale(items.map((row) => field(row, props.timeField))) : null;
  const promise =
    scale !== null && order.status === 'success'
      ? promiseOf(
          order.value,
          items.map(({ row }) => row),
          scale,
        )
      : null;
  // Entries that a person has asked for page by page are never folded away again.
  const foldable = whole && !readOnly && items.length > MOST_ROWS && items.length <= props.pageSize;
  const folded = foldable && !expanded;

  const showMore = () => {
    if (current?.nextCursor == null) return;
    const cursor = current.nextCursor;
    setState({ ...current, status: 'loading' });
    emit('page', { cursor });
    void fetchPage(cursor, current.items).then(setState);
  };

  return (
    <Authored author="record" className="gap-1">
      <section aria-labelledby={headingId} className="flex flex-col gap-3">
        <h3 id={headingId} className="text-passage-heading text-ink">
          {unbroken(props.caption)}
        </h3>
        {scale !== null && <TimeScale moments={scale} promise={promise} />}
        {scale !== null && promise !== null && (
          <p className="sr-only">{describePromise(promise, scale)}</p>
        )}
        {items.length > 0 && (
          <ol className="flex flex-col gap-1.5">
            {items.map((row, at) => {
              if (folded && at >= OUTER_ROWS && at < items.length - OUTER_ROWS) return null;
              const detail =
                props.detailField === undefined ? undefined : field(row, props.detailField);
              return (
                <li key={row.idx} className="flex items-baseline gap-2">
                  <span className="min-w-5 text-detail font-semibold text-ink2">{at + 1}</span>
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                    <EntryTime value={field(row, props.timeField)} />
                    <span className="min-w-0 text-body font-semibold wrap-break-word text-ink">
                      {unbroken(formatCell('text', field(row, props.titleField)))}
                    </span>
                    {detail !== undefined && detail !== null && (
                      <span className="min-w-0 text-body wrap-break-word text-ink2">
                        {unbroken(formatCell('text', detail))}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {foldable && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              ref={foldRef}
              type="button"
              aria-expanded={expanded}
              className={cx(BUTTON.outline, 'w-fit')}
              onClick={() => {
                setExpanded(!expanded);
              }}
            >
              {expanded ? 'Show fewer entries' : `Show all ${String(items.length)} entries`}
            </button>
            {folded && (
              <p className="text-label text-ink2">
                Entries {OUTER_ROWS + 1} to {items.length - OUTER_ROWS} are not shown.
              </p>
            )}
          </div>
        )}
        <div aria-live="polite" className="text-body empty:-mt-3">
          {status === 'loading' && (
            <div aria-busy="true">
              <span className="sr-only">Loading events…</span>
              {/* With entries on the page, the button below says that more are coming. */}
              {items.length === 0 && <EntriesSkeleton rows={Math.min(5, props.pageSize)} />}
            </div>
          )}
          {status === 'error' && <p className="text-bad">The events could not be loaded.</p>}
          {status === 'idle' && items.length === 0 && (
            <p className="text-ink2">No events to show.</p>
          )}
        </div>
        {current?.nextCursor != null && (
          <LoadingButton
            label={status === 'error' ? 'Try again' : 'Show more events'}
            loading={status === 'loading'}
            onClick={showMore}
          />
        )}
      </section>
    </Authored>
  );
}

export function Metric({ props }: NodeProps<PropsOf<typeof defs.Metric>>) {
  const { loadDatasetPage } = useHost();
  const load = useCallback(
    () => loadDatasetPage(props.datasetId, null, 1),
    [loadDatasetPage, props.datasetId],
  );
  const page = useAsync(load);

  return (
    <dl className={cx('flex flex-col gap-1', BOX)}>
      <dt className="text-label text-ink2">{unbroken(props.label)}</dt>
      <dd aria-busy={page.status === 'loading'} className="text-case-title text-ink">
        {page.status === 'loading' && (
          <>
            <span className="sr-only">Loading…</span>
            <Shape>
              <Line className="w-12" />
            </Shape>
          </>
        )}
        {page.status === 'error' && (
          <span className="text-body font-normal text-bad">Unavailable</span>
        )}
        {page.status === 'success' && formatNumber(page.value.rowCount)}
      </dd>
      {props.hint !== undefined && (
        <dd className="text-detail text-muted">{unbroken(props.hint)}</dd>
      )}
    </dl>
  );
}
