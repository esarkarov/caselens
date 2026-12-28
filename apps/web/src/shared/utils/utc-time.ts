const DATE_TIME_PARTS: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
};

const DATE_TIME = new Intl.DateTimeFormat('en-GB', DATE_TIME_PARTS);
const DATE_TIME_SECONDS = new Intl.DateTimeFormat('en-GB', {
  ...DATE_TIME_PARTS,
  second: '2-digit',
});

const DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * "23 Dec 2026, 22:56 UTC", whatever the reader's own time zone; with `seconds`,
 * "23 Dec 2026, 22:56:04 UTC".
 */
export const formatUtcDateTime = (
  at: string | Date,
  options: { readonly seconds?: boolean } = {},
): string =>
  `${(options.seconds === true ? DATE_TIME_SECONDS : DATE_TIME).format(new Date(at))} UTC`;

/** "23 Dec 2026", the UTC day; a date alone names no zone. */
export const formatUtcDate = (at: string | Date): string => DATE.format(new Date(at));
