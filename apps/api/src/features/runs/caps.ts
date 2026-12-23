import { RateLimitedError } from '../../platform/errors';

export type RunCap = 'daily_runs' | 'monthly_spend';

/** Which cap, never its amount: every role that can start a run reads these (ADR 0014, D9). */
export const CAP_MESSAGES: Readonly<Record<RunCap, string>> = {
  daily_runs:
    'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.',
  monthly_spend:
    "Your organization has reached this month's spending limit for agent runs. Runs can start again on the first day of next month (UTC).",
};

export interface Window {
  readonly start: Date;
  readonly end: Date;
}

/** The UTC day of `now`, as the usage screen counts days. */
export function utcDay(now: Date): Window {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return {
    start: new Date(start),
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)),
  };
}

/** The UTC month of `now`. */
export function utcMonth(now: Date): Window {
  return {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

export class RunCapReachedError extends RateLimitedError {
  constructor(
    readonly cap: RunCap,
    window: Window,
    now: Date,
  ) {
    super(CAP_MESSAGES[cap], Math.max(1, Math.ceil((window.end.getTime() - now.getTime()) / 1000)));
  }
}
