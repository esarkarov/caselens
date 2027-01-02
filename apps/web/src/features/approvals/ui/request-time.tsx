import { formatUtcDateTime } from '@/shared/utils/utc-time';

interface RequestTimeProps {
  at: string;
}

export function RequestTime({ at }: Readonly<RequestTimeProps>) {
  return <time dateTime={at}>{formatUtcDateTime(at)}</time>;
}
