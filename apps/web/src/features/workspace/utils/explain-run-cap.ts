import type { RunCapReached } from '../models/run-cap';

const OPENS_AT = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export function describeRunCap({ cap, opensAt }: RunCapReached): string {
  if (cap === 'other_runs') {
    return "Not started: other agent runs are still working, and together they could reach this month's spending limit. Try again when one of them has finished.";
  }
  const reached =
    cap === 'daily_runs'
      ? 'your organization has reached its daily limit of agent runs'
      : "your organization has reached this month's spending limit for agent runs";
  const fallback = cap === 'daily_runs' ? 'after midnight UTC' : 'next month';
  const when = opensAt === null ? fallback : `on ${OPENS_AT.format(opensAt)} UTC`;
  return `Not started: ${reached}, so no run was started. Runs can start again ${when}.`;
}
