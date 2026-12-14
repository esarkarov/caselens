const FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZoneName: 'short',
});

export const Timestamp = ({ at }: Readonly<{ at: string }>) => (
  <time dateTime={at}>{FORMAT.format(new Date(at))}</time>
);
