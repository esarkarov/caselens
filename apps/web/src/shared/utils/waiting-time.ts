const SECONDS_PER_MINUTE = 60;

export function describeWaitingTime(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return 'in a moment';
  if (seconds < SECONDS_PER_MINUTE) return `in ${countUnits(seconds, 'second')}`;
  return `in ${countUnits(Math.ceil(seconds / SECONDS_PER_MINUTE), 'minute')}`;
}

function countUnits(count: number, unit: string): string {
  return count === 1 ? `1 ${unit}` : `${String(count)} ${unit}s`;
}
