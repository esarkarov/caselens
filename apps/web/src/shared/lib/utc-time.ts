const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

const DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "23 Dec 2026, 22:56 UTC", whatever the reader's own time zone. */
export const formatUtcDateTime = (at: string | Date): string =>
  `${DATE_TIME.format(new Date(at))} UTC`;

/** "23 Dec 2026", the UTC day; a date alone names no zone. */
export const formatUtcDate = (at: string | Date): string => DATE.format(new Date(at));
