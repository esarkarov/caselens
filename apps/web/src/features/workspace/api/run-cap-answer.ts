import { ApiError } from '@/shared/api-client';

import type { RunCap, RunCapReached } from '../models/run-cap';

/** The API's words for a reached cap (ADR 0014, D9); they name the cap and never its amount. */
const CAP_MESSAGES: Readonly<Record<string, RunCap>> = {
  'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.':
    'daily_runs',
  "Your organization has reached this month's spending limit for agent runs. Runs can start again on the first day of next month (UTC).":
    'monthly_spend',
};

/** A `429` that names an organization's run cap, as opposed to a short rate limit. */
export function runCapReached(error: unknown, now: number = Date.now()): RunCapReached | null {
  if (!(error instanceof ApiError) || error.status !== 429) return null;
  // Its `Retry-After` is a fixed wait, not the time at which runs can start again.
  if (error.reason === 'other_runs_active') return { cap: 'other_runs', opensAt: null };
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
