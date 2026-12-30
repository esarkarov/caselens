import { useId } from 'react';

import { formatUtcDate } from '@/shared/utils/utc-time';

import type { DayRange } from '../schemas/day-range';
import { costAmount, costScale, costWords, type UsageDay } from '../utils/usage-cost';
import { daysIn } from '../utils/usage-range';

/** Few enough that two labels never meet on a phone. */
const LABELS_MAX = 4;
/** A cost above zero always has a bar that can be seen. */
const BAR_MIN = 1;
/** The part of its place that a bar fills. */
const BAR_SHARE = 0.7;

const percent = (value: number) => `${String(Math.round(value * 100) / 100)}%`;

const dayAndMonth = (day: string) => formatUtcDate(day).replace(/ \d{4}$/, '');

/** Evenly spaced places, the first and the last included. */
function labelledPlaces(count: number): readonly number[] {
  const labels = Math.min(LABELS_MAX, count);
  return Array.from({ length: labels }, (_, index) =>
    labels === 1 ? 0 : Math.round((index * (count - 1)) / (labels - 1)),
  );
}

/** Under the middle of its bar; with many narrow bars, the outer labels stay inside the chart. */
function labelAt(place: number, count: number) {
  if (count > 7 && place === 0) return { x: '0%', textAnchor: 'start' } as const;
  if (count > 7 && place === count - 1) return { x: '100%', textAnchor: 'end' } as const;
  return { x: percent(((place + 0.5) * 100) / count), textAnchor: 'middle' } as const;
}

export interface CostChartProps {
  /** The days with a run, oldest first. */
  readonly days: readonly UsageDay[];
  readonly range: DayRange;
}

/**
 * The cost of each day as bars. Positions are SVG attributes and colours are classes, because the
 * page allows no inline style. Without two days of data or any cost, there is nothing to compare.
 */
export function CostChart({ days, range }: CostChartProps) {
  const headingId = useId();
  const costs = days.flatMap(({ day, costMicros }) =>
    costMicros === null ? [] : [{ day, costMicros }],
  );
  const highest = costs.reduce<(typeof costs)[number] | null>(
    (most, cost) => (most === null || cost.costMicros > most.costMicros ? cost : most),
    null,
  );
  if (days.length < 2 || highest === null || highest.costMicros === 0) return null;

  const { top, ticks } = costScale(highest.costMicros);
  const places = daysIn(range);
  const width = 100 / places.length;
  const byDay = new Map(days.map((day) => [day.day, day]));
  const period = `${formatUtcDate(range.from)} to ${formatUtcDate(range.through)}`;
  const peak = `Highest: ${costWords(highest.costMicros)} on ${formatUtcDate(highest.day)}.`;
  const unknown = days.some(({ costMicros }) => costMicros === null);

  return (
    <section aria-labelledby={headingId} className="flex max-w-3xl flex-col gap-3">
      <h2 id={headingId} className="text-view-heading">
        Estimated cost per day
      </h2>
      <p className="text-body text-ink2">
        In US dollars (USD). A day without a run is an empty place. {peak}
        {unknown ? ' “?” is a day with a run that has no recorded cost.' : ''}
      </p>
      <div
        role="img"
        aria-label={`Bar chart of the estimated cost per day in USD, ${period}. ${peak} The table below has every number.`}
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 pt-2 text-label text-ink2"
      >
        <div className="flex h-44 flex-col-reverse justify-between text-right">
          {ticks.map((tick) => (
            <span key={tick} className="-my-2.5">
              {costAmount(tick)}
            </span>
          ))}
        </div>
        <svg className="h-44 w-full overflow-visible">
          {ticks.map((tick) => (
            <line
              key={tick}
              x1="0%"
              x2="100%"
              y1={percent(100 - (tick / top) * 100)}
              y2={percent(100 - (tick / top) * 100)}
              className={tick === 0 ? 'stroke-field' : 'stroke-line'}
            />
          ))}
          {places.map((day, place) => {
            const cost = byDay.get(day)?.costMicros;
            if (cost === undefined) return null;
            if (cost === null || cost === 0) {
              return (
                <text
                  key={day}
                  x={percent((place + 0.5) * width)}
                  y="98%"
                  textAnchor="middle"
                  className="fill-ink2"
                >
                  {cost === null ? '?' : '0'}
                </text>
              );
            }
            const height = Math.max(BAR_MIN, (cost / top) * 100);
            return (
              <rect
                key={day}
                x={percent((place + (1 - BAR_SHARE) / 2) * width)}
                y={percent(100 - height)}
                width={percent(width * BAR_SHARE)}
                height={percent(height)}
                className="fill-accent"
              />
            );
          })}
        </svg>
        <svg data-axis="days" className="col-start-2 h-5 w-full overflow-visible">
          {labelledPlaces(places.length).map((place) => (
            <text key={place} {...labelAt(place, places.length)} y="15" className="fill-ink2">
              {dayAndMonth(places[place] ?? '')}
            </text>
          ))}
        </svg>
      </div>
    </section>
  );
}
