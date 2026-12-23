import { ApiError } from '@/shared/api-client';

export type RunCap = 'daily_runs' | 'monthly_spend';

/** The API's words for a reached cap (ADR 0014, D9); they name the cap and never its amount. */
const CAP_MESSAGES: Readonly<Record<string, RunCap>> = {
  'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.':
    'daily_runs',
  "Your organization has reached this month's spending limit for agent runs. Runs can start again on the first day of next month (UTC).":
    'monthly_spend',
};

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

/** A `429` that names an organization's run cap, as opposed to a short rate limit. */
export function runCapReached(error: unknown, now: number = Date.now()): RunCapReached | null {
  if (!(error instanceof ApiError) || error.status !== 429) return null;
  const { body } = error;
  if (typeof body !== 'object' || body === null || !('error' in body)) return null;
  const envelope = body.error;
  if (typeof envelope !== 'object' || envelope === null || !('message' in envelope)) return null;
  const { message } = envelope;
  const cap =
    typeof message === 'string' && Object.hasOwn(CAP_MESSAGES, message)
      ? CAP_MESSAGES[message]
      : undefined;
  if (cap === undefined) return null;
  const seconds = error.retryAfterSeconds;
  return { cap, opensAt: seconds === null ? null : new Date(now + seconds * 1000) };
}

export function describeRunCap({ cap, opensAt }: RunCapReached): string {
  const reached =
    cap === 'daily_runs'
      ? 'your organization has reached its daily limit of agent runs'
      : "your organization has reached this month's spending limit for agent runs";
  const fallback = cap === 'daily_runs' ? 'after midnight UTC' : 'next month';
  const when = opensAt === null ? fallback : `on ${OPENS_AT.format(opensAt)} UTC`;
  return `Not started: ${reached}, so no run was started. Runs can start again ${when}.`;
}
