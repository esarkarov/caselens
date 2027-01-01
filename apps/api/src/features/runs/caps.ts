import type { RunUsage } from '@caselens/contracts';
import { RUN_CAP_DEFAULTS, type StoredRunBudgets } from '@caselens/db';

import { RateLimitedError } from '../../platform/errors';

export type AttemptBudgets = Required<StoredRunBudgets>;

type TokenBudgets = Pick<AttemptBudgets, 'maxInputTokens' | 'maxOutputTokens'>;

export function withInputBudget(stored: StoredRunBudgets): AttemptBudgets {
  return { ...stored, maxInputTokens: stored.maxInputTokens ?? RUN_CAP_DEFAULTS.runMaxInputTokens };
}

/**
 * The most tokens one attempt is charged for. A response may start one token below the output
 * budget and be as long as the budget that was left when its phase began, so output can reach
 * almost twice the budget. Input can pass its budget only by what the last request added to the
 * one before it, which no setting bounds and which is not counted here (ADR 0014).
 */
export function worstCaseUsage({ maxInputTokens, maxOutputTokens }: TokenBudgets): RunUsage {
  return { inputTokens: maxInputTokens, outputTokens: 2 * maxOutputTokens - 1 };
}

export interface ActiveSpend extends TokenBudgets {
  readonly attempt: number;
  readonly costMicros: bigint;
}

/**
 * What an active run holds of the ceiling. The recorded cost does not say how much of it came from
 * earlier attempts, so a retried run holds all of it and a whole attempt: too much, never too little.
 */
export function reservedCost(run: ActiveSpend, attemptCost: bigint): bigint {
  if (run.attempt > 1) return run.costMicros + attemptCost;
  return run.costMicros > attemptCost ? run.costMicros : attemptCost;
}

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
