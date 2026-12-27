import type { JsonObject, JsonValue } from '@caselens/contracts';

import {
  formatDate,
  formatDateTime,
  formatDayMonth,
  formatLongDate,
  momentOf as momentOfText,
  utcDay,
} from '../format';
import { calendarDays, delayOf } from './order-record';

/** In percent of the scale; at 320 px it is just wider than one numbered point. */
const NEAREST = 8.5;
/** Between the middle of a point and the promise line. */
const NEAREST_TO_LINE = 5;
const PER_LANE = 12;
const MOST_ENTRIES = 24;
const FEWEST_ENTRIES = 3;
const LANE_HEIGHT = 24;
const LABEL_HEIGHT = 18;
const RADIUS = 9;
const DAY_MS = 86_400_000;
/** What `getRowsPage` of the API shows for the carrier's code `delivered`. */
const DELIVERED = 'delivered';

/** Milliseconds, only for a value that names one moment without guessing. */
export const momentOf = (value: JsonValue | undefined): number | null =>
  typeof value === 'string' ? momentOfText(value) : null;

/** Whether the moments never go back, or never go forward. */
export const inOrder = (moments: readonly number[]): boolean =>
  moments.every((moment, at) => at === 0 || moment >= (moments[at - 1] ?? moment)) ||
  moments.every((moment, at) => at === 0 || moment <= (moments[at - 1] ?? moment));

export interface ScalePoint {
  /** Percent of the scale from the earliest to the latest moment. */
  readonly x: number;
  readonly lane: number;
}

export interface Scale {
  readonly points: readonly ScalePoint[];
  /** Where the line of the promise stands, in percent; null without a promise. */
  readonly line: number | null;
}

interface Placed {
  readonly at: number;
  readonly moment: number;
  x: number;
}

/** Moves the points of a row apart until none covers its neighbour, between two edges. */
function spread(row: readonly Placed[], from: number, to: number): void {
  let limit = from;
  for (const point of row) {
    point.x = Math.max(point.x, limit);
    limit = point.x + NEAREST;
  }
  limit = to;
  for (const point of [...row].reverse()) {
    point.x = Math.min(point.x, limit);
    limit = point.x - NEAREST;
  }
}

/** The width that so many points need on one side of the line. */
const roomFor = (count: number): number =>
  count === 0 ? 0 : NEAREST_TO_LINE + (count - 1) * NEAREST;

/**
 * Where each moment stands, in the order given, and the line of the promise. Points that would cover
 * each other or the line are moved just far enough apart; many points take turns on several lanes.
 * The scale grows to hold the promise.
 */
export function timeScale(moments: readonly number[], promise: number | null = null): Scale {
  const all = promise === null ? moments : [...moments, promise];
  const first = Math.min(...all);
  const span = Math.max(...all) - first;
  const percent = (moment: number) => ((moment - first) / span) * 100;
  const lanes = Math.ceil(all.length / PER_LANE);
  const ranked: Placed[] = moments
    .map((moment, at) => ({ at, moment, x: percent(moment) }))
    .sort((a, b) => a.x - b.x);
  const rows = Array.from({ length: lanes }, (_lane, lane) =>
    ranked.filter((_point, rank) => rank % lanes === lane),
  ).map((row) => {
    const after = promise === null ? row.length : row.filter((p) => p.moment <= promise).length;
    return { before: row.slice(0, after), after: row.slice(after) };
  });
  let line: number | null = null;
  if (promise !== null) {
    const least = Math.max(...rows.map(({ before }) => roomFor(before.length)));
    const most = 100 - Math.max(...rows.map(({ after }) => roomFor(after.length)));
    line = Math.min(Math.max(percent(promise), least), most);
  }
  const points: ScalePoint[] = [];
  rows.forEach(({ before, after }, lane) => {
    spread(before, 0, line === null ? 100 : line - NEAREST_TO_LINE);
    spread(after, line === null ? 0 : line + NEAREST_TO_LINE, 100);
    for (const { at, x } of [...before, ...after]) points[at] = { x, lane };
  });
  return { points, line };
}

/** Whether the entries can stand on a scale: enough of them, each at a moment, not all the same. */
export function momentsForScale(values: readonly (JsonValue | undefined)[]): number[] | null {
  if (values.length < FEWEST_ENTRIES || values.length > MOST_ENTRIES) return null;
  const moments = values.map(momentOf).filter((moment) => moment !== null);
  return moments.length === values.length && inOrder(moments) && new Set(moments).size > 1
    ? moments
    : null;
}

export interface OrderPromise {
  /** The promised UTC day as an ISO date. */
  readonly day: string;
  /** The last moment of that day: a delivery on it is on time. */
  readonly end: number;
  readonly late: {
    readonly calendarDaysLate: number;
    /** The entry that is the delivered scan. */
    readonly at: number;
  } | null;
}

/**
 * The promise of an order beside its scans. The delivery counts as late only where the server
 * counted the days and the delivered scan is on the day that the order names.
 */
export function promiseOf(
  order: JsonObject | null,
  rows: readonly JsonObject[],
  moments: readonly number[],
): OrderPromise | null {
  const day = order === null ? null : utcDay(order.promisedBy);
  if (order === null || day === null) return null;
  const end = Date.parse(day) + DAY_MS - 1;
  const delay = delayOf(order);
  const delivered = rows.flatMap(({ status }, at) => {
    const moment = moments[at];
    const isDelivery = typeof status === 'string' && status.toLowerCase() === DELIVERED;
    return moment !== undefined && isDelivery ? [{ at, moment }] : [];
  });
  const last = delivered.reduce<(typeof delivered)[number] | null>(
    (latest, scan) => (latest === null || scan.moment > latest.moment ? scan : latest),
    null,
  );
  const agrees =
    delay !== null &&
    delivered.every(({ moment }) => utcDay(new Date(moment).toISOString()) === delay.deliveredDay);
  return {
    day,
    end,
    late:
      last !== null && agrees ? { calendarDaysLate: delay.calendarDaysLate, at: last.at } : null,
  };
}

const lateLabel = (calendarDaysLate: number): string => `${calendarDays(calendarDaysLate)} late`;

/** What the line and the late period show, for a reader who does not see the scale. */
export function describePromise(
  { day, end, late }: OrderPromise,
  moments: readonly number[],
): string {
  const before = moments.flatMap((moment, at) => (moment <= end ? [at + 1] : []));
  const after = moments.flatMap((moment, at) => (moment > end ? [at + 1] : []));
  const ascending = (moments[0] ?? 0) <= (moments.at(-1) ?? 0);
  const [near, far] = ascending ? [before.at(-1), after[0]] : [before[0], after.at(-1)];
  const place =
    near === undefined
      ? 'before all entries'
      : far === undefined
        ? 'after all entries'
        : `between entries ${String(Math.min(near, far))} and ${String(Math.max(near, far))}`;
  const promised = `Promised ${formatLongDate(day)}, ${place}.`;
  return late === null
    ? promised
    : `${promised} From there to entry ${String(late.at + 1)}, the delivery: ${lateLabel(late.calendarDaysLate)}.`;
}

const labelText = 'fill-current text-detail';

function LatePeriod({
  line,
  to,
  y,
  labelY,
  calendarDaysLate,
}: Readonly<{ line: number; to: number; y: number; labelY: number; calendarDaysLate: number }>) {
  const right = to >= 55;
  return (
    <g data-late-period="">
      <line
        x1={`${String(line)}%`}
        x2={`${String(to)}%`}
        y1={y}
        y2={y}
        strokeWidth="6"
        className="stroke-ink2 forced-colors:stroke-current"
      />
      <text
        x={`${String(right ? to : line)}%`}
        y={labelY}
        dy="0.35em"
        textAnchor={right ? 'end' : 'start'}
        className={`${labelText} font-semibold`}
      >
        {lateLabel(calendarDaysLate)}
      </text>
    </g>
  );
}

/**
 * The entries at their distance in time, numbered like the rows below, with the line of the promise
 * and the late period where the order states them. It says nothing the rows and `describePromise` do
 * not say, so it is hidden from screen readers, and all points look the same.
 */
export function TimeScale({
  moments,
  promise,
}: {
  readonly moments: readonly number[];
  readonly promise: OrderPromise | null;
}) {
  const { points, line } = timeScale(moments, promise?.end ?? null);
  const lanes = [...new Set(points.map(({ lane }) => lane))].sort((a, b) => a - b);
  const top = line === null ? 0 : LABEL_HEIGHT;
  const bottom = top + LANE_HEIGHT * lanes.length;
  const middle = (lane: number) => top + LANE_HEIGHT * (lane + 0.5);
  const late = promise?.late ?? null;
  const delivered = late === null ? undefined : points[late.at];
  const all = promise === null ? moments : [...moments, promise.end];
  const outer = [Math.min(...all), Math.max(...all)].map((moment) =>
    new Date(moment).toISOString(),
  );
  const [from = '', to = ''] = outer;
  const format = formatDate(from) === formatDate(to) ? formatDateTime : formatDate;
  return (
    <div aria-hidden="true" className="flex flex-col gap-1 text-ink">
      <div className="px-2.5">
        <svg
          width="100%"
          height={bottom + (late === null ? 0 : LABEL_HEIGHT)}
          className="block overflow-visible"
          focusable="false"
        >
          {lanes.map((lane) => (
            <line
              key={lane}
              x1="0"
              x2="100%"
              y1={middle(lane)}
              y2={middle(lane)}
              className="stroke-field forced-colors:stroke-current"
            />
          ))}
          {line !== null && late !== null && delivered !== undefined && (
            <LatePeriod
              line={line}
              to={delivered.x}
              y={middle(delivered.lane)}
              labelY={bottom + LABEL_HEIGHT / 2}
              calendarDaysLate={late.calendarDaysLate}
            />
          )}
          {line !== null && promise !== null && (
            <g data-promise="">
              <line
                x1={`${String(line)}%`}
                x2={`${String(line)}%`}
                y1="0"
                y2={bottom}
                strokeWidth="2"
                className="stroke-ink forced-colors:stroke-current"
              />
              <text
                x={`${String(line)}%`}
                dx={line < 50 ? 5 : -5}
                y={LABEL_HEIGHT / 2}
                dy="0.35em"
                textAnchor={line < 50 ? 'start' : 'end'}
                className={labelText}
              >
                Promised {formatDayMonth(promise.day)}
              </text>
            </g>
          )}
          {points.map(({ x, lane }, at) => (
            <g key={at}>
              <circle
                cx={`${String(x)}%`}
                cy={middle(lane)}
                r={RADIUS}
                strokeWidth="1.5"
                className="fill-sheet stroke-ink forced-colors:fill-[Canvas] forced-colors:stroke-current"
              />
              <text
                x={`${String(x)}%`}
                y={middle(lane)}
                dy="0.35em"
                textAnchor="middle"
                className="fill-current text-detail font-semibold"
              >
                {at + 1}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div className="flex justify-between gap-3 text-detail text-ink2">
        <span>{format(from)}</span>
        <span className="text-right">{format(to)}</span>
      </div>
    </div>
  );
}
