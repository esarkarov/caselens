import type * as defs from '@caselens/catalog';
import type { JsonObject } from '@caselens/contracts';
import { useId } from 'react';

import {
  formatDayMonth,
  formatLongDate,
  formatLongRange,
  formatNumber,
  formatWeekday,
  utcDay,
} from '../format';
import type { NodeProps, PropsOf } from '../registry';
import { Authored } from './authorship';
import { calendarDays, delayOf, useOrder, wholeNumber } from './order-record';
import { Line, Shape } from './skeleton';
import { cx } from './styles';
import { unbroken } from './unbroken';

const MOST_BOXES = 10;

const DAY_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-1';

interface Count {
  readonly calendarDaysLate: number;
  readonly weekdays: number;
  /** As the server listed them; null for a delay too long to list. */
  readonly days: readonly string[] | null;
}

/** Null when the record holds no count, or one that does not agree with its own list of days. */
function countOf(order: JsonObject): Count | null {
  const delay = delayOf(order);
  const weekdays = wholeNumber(order.weekdaysLate);
  if (delay === null || weekdays === null) return null;
  const { calendarDaysLate } = delay;
  const listed = order.weekdaysAfterPromise;
  if (listed === undefined) {
    return weekdays > MOST_BOXES ? { calendarDaysLate, weekdays, days: null } : null;
  }
  if (!Array.isArray(listed) || listed.length !== weekdays) return null;
  const days = listed.filter((day) => typeof day === 'string').filter((day) => utcDay(day) === day);
  return days.length === weekdays ? { calendarDaysLate, weekdays, days } : null;
}

function DayBoxes({
  days,
  questioned,
  headingId,
}: Readonly<{ days: readonly string[]; questioned: ReadonlySet<string>; headingId: string }>) {
  return (
    <ol aria-labelledby={headingId} className={DAY_GRID}>
      {days.map((day, at) => {
        const marked = questioned.has(day);
        const newMonth = day.slice(0, 7) !== days[at - 1]?.slice(0, 7);
        return (
          <li
            key={day}
            className={cx(
              'relative flex flex-col items-center px-0.5 py-1 text-center',
              marked
                ? 'border-2 border-dashed border-markline bg-mark text-markink'
                : 'border border-field bg-sheet text-ink',
            )}
          >
            <span className="text-body font-semibold">{at + 1}</span>{' '}
            <span className="sr-only">
              {formatWeekday(day)} {formatLongDate(day)}
            </span>
            <span aria-hidden="true" className="text-detail whitespace-nowrap">
              {formatWeekday(day)} {newMonth ? formatDayMonth(day) : Number(day.slice(8))}
            </span>
            {marked && <span className="text-detail font-semibold"> Questioned</span>}
          </li>
        );
      })}
    </ol>
  );
}

function sentenceOf({ calendarDaysLate, weekdays, days }: Count): string | null {
  if (weekdays === 0) {
    return `Delivered ${calendarDays(calendarDaysLate)} after the promise. No weekday lies between.`;
  }
  if (weekdays <= MOST_BOXES) return null;
  const [from, to] = [days?.[0], days?.at(-1)];
  const range = from === undefined || to === undefined ? '' : `, from ${formatLongRange(from, to)}`;
  return `${formatNumber(weekdays)} weekdays${range}.`;
}

/** A delay that policy is about has about six weekdays, which fill one row of a wide view. */
function WeekdaysSkeleton() {
  return (
    <Authored author="caselens" withdrawn className="gap-1">
      <div aria-busy="true" className="flex flex-col gap-2">
        <p className="sr-only">Loading the weekdays…</p>
        <Shape className="text-passage-heading">
          <Line className="w-3/5" />
        </Shape>
        <Shape>
          <span className={DAY_GRID}>
            {Array.from({ length: 6 }, (_, at) => (
              <span
                key={at}
                className="flex flex-col items-center border border-line px-0.5 py-1 text-body"
              >
                <Line className="w-3" />
                <Line className="w-10 text-detail" />
              </span>
            ))}
          </span>
        </Shape>
        <Shape className="text-label">
          <Line />
          <Line className="w-3/5" />
        </Shape>
      </div>
    </Authored>
  );
}

export function WeekdayCount({ props }: NodeProps<PropsOf<typeof defs.WeekdayCount>>) {
  const order = useOrder(props.orderDatasetId);
  const headingId = useId();
  if (order.status === 'loading') return <WeekdaysSkeleton />;
  const count = order.status === 'success' && order.value !== null ? countOf(order.value) : null;
  if (count === null) return null;
  const questions = props.questionedDates ?? [];
  const sentence = sentenceOf(count);
  return (
    <div className="flex flex-col gap-3">
      <Authored author="caselens" className="gap-1">
        <div className="flex flex-col gap-2">
          <h3 id={headingId} className="text-passage-heading text-ink">
            Weekdays after the promise
          </h3>
          {sentence === null ? (
            <DayBoxes
              days={count.days ?? []}
              questioned={new Set(questions.map(({ date }) => date))}
              headingId={headingId}
            />
          ) : (
            <p className="text-body text-ink">{sentence}</p>
          )}
          <p className="text-label text-ink2">
            Counted by CaseLens from the dates of the order. These are weekdays, not business days:
            holidays are not left out.
          </p>
        </div>
      </Authored>
      {questions.length > 0 && (
        <Authored author="question" className="gap-1">
          <ul className="flex flex-col gap-1 text-body text-ink">
            {questions.map(({ date, reason }) => (
              <li key={date} className="min-w-0 wrap-break-word">
                <span className="font-semibold">{formatLongDate(date)}:</span> {unbroken(reason)}
              </li>
            ))}
          </ul>
        </Authored>
      )}
    </div>
  );
}
