const DAY_MS = 86_400_000;
/** About a year. The row of an order must stay small enough to be shown to the agent. */
const MOST_LISTED_WEEKDAYS = 260;
const ISO_TIME = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

/** Counted by the server, so that nobody else counts days (ADR 0010, GA-4). */
export interface OrderDelay {
  readonly calendarDaysLate: number;
  /** Mondays to Fridays after the promised day, up to and including the day of delivery. */
  readonly weekdaysLate: number;
  /** Those weekdays as ISO dates; absent when there are more than 260. */
  readonly weekdaysAfterPromise?: string[];
}

/** The number of the UTC day, or null when the value names no real day. */
function utcDay(value: string): number | null {
  const date = ISO_TIME.exec(value)?.[1];
  if (date === undefined) return null;
  const midnight = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(midnight.getTime()) || !midnight.toISOString().startsWith(date)) return null;
  const moment = Date.parse(value);
  return Number.isNaN(moment) ? null : Math.floor(moment / DAY_MS);
}

function isWeekday(day: number): boolean {
  const ofWeek = new Date(day * DAY_MS).getUTCDay();
  return ofWeek !== 0 && ofWeek !== 6;
}

/** Null unless both dates are valid and the delivery came after the promised day. */
export function orderDelay(promisedBy: string, deliveredAt: string | null): OrderDelay | null {
  const promised = utcDay(promisedBy);
  const delivered = deliveredAt === null ? null : utcDay(deliveredAt);
  if (promised === null || delivered === null || delivered <= promised) return null;
  let weekdaysLate = 0;
  const listed: string[] = [];
  for (let day = promised + 1; day <= delivered; day += 1) {
    if (!isWeekday(day)) continue;
    weekdaysLate += 1;
    if (weekdaysLate <= MOST_LISTED_WEEKDAYS) {
      listed.push(new Date(day * DAY_MS).toISOString().slice(0, 10));
    }
  }
  return {
    calendarDaysLate: delivered - promised,
    weekdaysLate,
    ...(weekdaysLate > MOST_LISTED_WEEKDAYS ? {} : { weekdaysAfterPromise: listed }),
  };
}
