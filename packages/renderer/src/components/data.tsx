import type * as defs from '@caselens/catalog';
import { Money, type DatasetRow, type JsonValue } from '@caselens/contracts';
import { useCallback, useEffect, useId, useState } from 'react';

import { useHost } from '../context';
import { formatCell, formatDateTime, formatNumber, type CellKind } from '../format';
import type { NodeProps, PropsOf } from '../registry';
import { BUTTON, FOCUS_RING, TONE_BADGE, cx } from './styles';
import { useAsync } from './use-async';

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

function SkeletonRows({ columns }: { readonly columns: number }) {
  return (
    <>
      {[0, 1, 2].map((row) => (
        <tr key={row} aria-hidden="true">
          {Array.from({ length: columns }, (_cell, index) => (
            <td key={index} className="px-3 py-2">
              <div className="h-4 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function Cell({ kind, value }: { readonly kind: CellKind; readonly value: JsonValue | undefined }) {
  const text = formatCell(kind, value);
  if (kind === 'badge' && text !== '—') {
    return (
      <span
        className={cx(
          'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
          TONE_BADGE.neutral,
        )}
      >
        {text}
      </span>
    );
  }
  return <>{text}</>;
}

export function DataTable({ props, emit }: NodeProps<PropsOf<typeof defs.DataTable>>) {
  const { loadDatasetPage } = useHost();
  const radioName = useId();
  const [paging, setPaging] = useState<{ datasetId: string; cursors: (string | null)[] }>({
    datasetId: props.datasetId,
    cursors: [null],
  });
  const cursors = paging.datasetId === props.datasetId ? paging.cursors : [null];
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

  const goTo = (nextCursors: (string | null)[]) => {
    setPaging({ datasetId: props.datasetId, cursors: nextCursors });
    emit('page', { cursor: nextCursors.at(-1) ?? null });
  };

  const toggleSort = (key: string) => {
    const direction: SortDirection =
      sort?.key === key && sort.direction === 'ascending' ? 'descending' : 'ascending';
    setSort({ key, direction });
    emit('sort', { key, direction });
  };

  const firstRow = page.status === 'success' ? page.value.items[0]?.idx : undefined;
  const lastRow = page.status === 'success' ? page.value.items.at(-1)?.idx : undefined;

  return (
    <div className="flex flex-col gap-2">
      <div
        role="region"
        aria-label={props.caption}
        tabIndex={0}
        className={cx('overflow-x-auto rounded-md border border-slate-200', FOCUS_RING)}
      >
        <table className="w-full border-collapse text-left text-sm">
          <caption className="px-3 py-2 text-left text-base font-semibold text-slate-900">
            {props.caption}
          </caption>
          <thead className="bg-slate-50">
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
                  className="px-3 py-2 font-medium text-slate-700"
                >
                  <button
                    type="button"
                    onClick={() => {
                      toggleSort(column.key);
                    }}
                    className={cx('inline-flex items-center gap-1 rounded-sm', FOCUS_RING)}
                  >
                    {column.label}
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
            {page.status === 'loading' && <SkeletonRows columns={columnCount} />}
            {page.status === 'error' && (
              <tr>
                <td colSpan={columnCount} className="px-3 py-3 text-red-800">
                  The rows could not be loaded.
                </td>
              </tr>
            )}
            {page.status === 'success' && rows.length === 0 && (
              <tr>
                <td colSpan={columnCount} className="px-3 py-3 text-slate-700">
                  No rows to show.
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.idx} className="border-t border-slate-200">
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
                      'px-3 py-2 text-slate-900',
                      (column.kind === 'number' || column.kind === 'money') &&
                        'text-right tabular-nums',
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
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-700">
        <p aria-live="polite">
          {page.status === 'success' && firstRow !== undefined && lastRow !== undefined
            ? `Rows ${formatNumber(firstRow + 1)}–${formatNumber(lastRow + 1)} of ${formatNumber(page.value.rowCount)}`
            : ''}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className={BUTTON.secondary}
            disabled={cursors.length <= 1}
            onClick={() => {
              goTo(cursors.slice(0, -1));
            }}
          >
            Previous page
          </button>
          <button
            type="button"
            className={BUTTON.secondary}
            disabled={page.status !== 'success' || page.value.nextCursor === null}
            onClick={() => {
              if (page.status === 'success' && page.value.nextCursor !== null) {
                goTo([...cursors, page.value.nextCursor]);
              }
            }}
          >
            Next page
          </button>
        </div>
      </div>
    </div>
  );
}

interface TimelineState {
  readonly key: string;
  readonly items: readonly DatasetRow[];
  readonly nextCursor: string | null;
  readonly status: 'idle' | 'loading' | 'error';
}

export function Timeline({ props, emit }: NodeProps<PropsOf<typeof defs.Timeline>>) {
  const { loadDatasetPage } = useHost();
  const headingId = useId();
  const key = `${props.datasetId}:${String(props.pageSize)}`;
  const [state, setState] = useState<TimelineState | null>(null);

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
  const items = [...(current?.items ?? [])].sort((a, b) => {
    const order = compareValues(field(a, props.timeField), field(b, props.timeField));
    return props.order === 'asc' ? order : -order;
  });

  const showMore = () => {
    if (current?.nextCursor == null) return;
    const cursor = current.nextCursor;
    setState({ ...current, status: 'loading' });
    emit('page', { cursor });
    void fetchPage(cursor, current.items).then(setState);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h3 id={headingId} className="text-base font-semibold text-slate-900">
        {props.caption}
      </h3>
      {items.length > 0 && (
        <ol className="flex flex-col gap-3 border-l-2 border-slate-200 pl-4">
          {items.map((row) => {
            const time = field(row, props.timeField);
            const title = field(row, props.titleField);
            const detail =
              props.detailField === undefined ? undefined : field(row, props.detailField);
            return (
              <li key={row.idx} className="flex flex-col">
                {typeof time === 'string' ? (
                  <time dateTime={time} className="text-xs text-slate-600 tabular-nums">
                    {formatDateTime(time) ?? time}
                  </time>
                ) : (
                  <span className="text-xs text-slate-600">Time unknown</span>
                )}
                <span className="text-sm font-medium text-slate-900">
                  {formatCell('text', title)}
                </span>
                {detail !== undefined && detail !== null && (
                  <span className="text-sm text-slate-700">{formatCell('text', detail)}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <div aria-live="polite" className="text-sm">
        {status === 'loading' && (
          <div aria-busy="true" className="flex flex-col gap-2">
            <span className="sr-only">Loading events…</span>
            <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
            <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
          </div>
        )}
        {status === 'error' && <p className="text-red-800">The events could not be loaded.</p>}
        {status === 'idle' && items.length === 0 && (
          <p className="text-slate-700">No events to show.</p>
        )}
      </div>
      {status !== 'loading' && current?.nextCursor != null && (
        <button type="button" className={cx(BUTTON.secondary, 'w-fit')} onClick={showMore}>
          {status === 'error' ? 'Try again' : 'Show more events'}
        </button>
      )}
    </section>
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
    <dl className="flex flex-col gap-1 rounded-md border border-slate-200 bg-white p-4">
      <dt className="text-sm text-slate-700">{props.label}</dt>
      <dd
        aria-busy={page.status === 'loading'}
        className="text-3xl font-semibold text-slate-900 tabular-nums"
      >
        {page.status === 'loading' && (
          <span className="text-base font-normal text-slate-600">Loading…</span>
        )}
        {page.status === 'error' && (
          <span className="text-base font-normal text-red-800">Unavailable</span>
        )}
        {page.status === 'success' && formatNumber(page.value.rowCount)}
      </dd>
      {props.hint !== undefined && <dd className="text-xs text-slate-600">{props.hint}</dd>}
    </dl>
  );
}
