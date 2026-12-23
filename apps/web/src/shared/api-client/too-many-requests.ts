const MINUTE = 60;

const plural = (count: number, unit: string) => `${String(count)} ${unit}${count === 1 ? '' : 's'}`;

/**
 * For a `429`, how long to wait in words ("in 45 seconds"); `null` for any other error. It reads
 * the error by shape, so the root-layout chain can use it without loading Axios or Zod.
 */
export function tooManyRequestsWait(error: unknown): string | null {
  if (!(error instanceof Error) || !('status' in error) || error.status !== 429) return null;
  const seconds = 'retryAfterSeconds' in error ? error.retryAfterSeconds : null;
  if (typeof seconds !== 'number' || seconds <= 0) return 'in a moment';
  return seconds < MINUTE
    ? `in ${plural(seconds, 'second')}`
    : `in ${plural(Math.ceil(seconds / MINUTE), 'minute')}`;
}
