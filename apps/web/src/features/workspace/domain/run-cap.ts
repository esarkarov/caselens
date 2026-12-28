export type RunCap = 'daily_runs' | 'monthly_spend';

export interface RunCapReached {
  readonly cap: RunCap;
  /** When runs can start again, from `Retry-After`; `null` when the server did not say. */
  readonly opensAt: Date | null;
}

const OPENS_AT = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export function describeRunCap({ cap, opensAt }: RunCapReached): string {
  const reached =
    cap === 'daily_runs'
      ? 'your organization has reached its daily limit of agent runs'
      : "your organization has reached this month's spending limit for agent runs";
  const fallback = cap === 'daily_runs' ? 'after midnight UTC' : 'next month';
  const when = opensAt === null ? fallback : `on ${OPENS_AT.format(opensAt)} UTC`;
  return `Not started: ${reached}, so no run was started. Runs can start again ${when}.`;
}
