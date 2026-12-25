import type { JsonValue } from '@caselens/contracts';

import { formatDate, formatDateTime } from '../format';

/** In percent of the scale; at 320 px it is just wider than one numbered point. */
const NEAREST = 8.5;
const PER_LANE = 12;
const MOST_ENTRIES = 24;
const FEWEST_ENTRIES = 3;
const LANE_HEIGHT = 24;
const RADIUS = 9;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

/** Milliseconds, only for a value that names one moment without guessing. */
export function momentOf(value: JsonValue | undefined): number | null {
  if (typeof value !== 'string' || !ISO_TIME.test(value)) return null;
  const moment = Date.parse(value);
  return Number.isNaN(moment) ? null : moment;
}

/** Whether the moments never go back, or never go forward. */
export const inOrder = (moments: readonly number[]): boolean =>
  moments.every((moment, at) => at === 0 || moment >= (moments[at - 1] ?? moment)) ||
  moments.every((moment, at) => at === 0 || moment <= (moments[at - 1] ?? moment));

export interface ScalePoint {
  /** Percent of the scale from the earliest to the latest moment. */
  readonly x: number;
  readonly lane: number;
}

/**
 * Where each moment stands, in the order given. Points that would cover each other are moved just
 * far enough apart; many points take turns on several lanes.
 */
export function timeScale(moments: readonly number[]): ScalePoint[] {
  const first = Math.min(...moments);
  const span = Math.max(...moments) - first;
  const lanes = Math.ceil(moments.length / PER_LANE);
  const ranked = moments
    .map((moment, at) => ({ at, x: ((moment - first) / span) * 100 }))
    .sort((a, b) => a.x - b.x);
  const placed: ScalePoint[] = [];
  for (let lane = 0; lane < lanes; lane += 1) {
    const row = ranked.filter((_point, rank) => rank % lanes === lane);
    let limit = 0;
    for (const point of row) {
      point.x = Math.max(point.x, limit);
      limit = point.x + NEAREST;
    }
    limit = 100;
    for (const point of row.reverse()) {
      point.x = Math.min(point.x, limit);
      limit = point.x - NEAREST;
      placed[point.at] = { x: point.x, lane };
    }
  }
  return placed;
}

/** Whether the entries can stand on a scale: enough of them, each at a moment, not all the same. */
export function momentsForScale(values: readonly (JsonValue | undefined)[]): number[] | null {
  if (values.length < FEWEST_ENTRIES || values.length > MOST_ENTRIES) return null;
  const moments = values.map(momentOf).filter((moment) => moment !== null);
  return moments.length === values.length && inOrder(moments) && new Set(moments).size > 1
    ? moments
    : null;
}

/**
 * The entries at their distance in time, numbered like the rows below. It says nothing the rows do
 * not say, so it is hidden from screen readers, and all points look the same.
 */
export function TimeScale({ moments }: { readonly moments: readonly number[] }) {
  const points = timeScale(moments);
  const lanes = [...new Set(points.map(({ lane }) => lane))];
  const middle = (lane: number) => LANE_HEIGHT * (lane + 0.5);
  const outer = [Math.min(...moments), Math.max(...moments)].map((moment) =>
    new Date(moment).toISOString(),
  );
  const [from = '', to = ''] = outer;
  const format = formatDate(from) === formatDate(to) ? formatDateTime : formatDate;
  return (
    <div aria-hidden="true" className="flex flex-col gap-1 text-ink">
      <div className="px-2.5">
        <svg
          width="100%"
          height={LANE_HEIGHT * lanes.length}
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
