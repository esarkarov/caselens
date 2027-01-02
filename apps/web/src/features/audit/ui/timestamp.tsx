import { formatUtcDateTime } from '@/shared/utils/utc-time';

export const Timestamp = ({ at }: Readonly<{ at: string }>) => (
  <time dateTime={at}>{formatUtcDateTime(at, { seconds: true })}</time>
);
