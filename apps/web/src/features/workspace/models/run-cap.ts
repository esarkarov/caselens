export type RunCap = 'daily_runs' | 'monthly_spend';

export interface RunCapReached {
  readonly cap: RunCap;
  /** When runs can start again, from `Retry-After`; `null` when the server did not say. */
  readonly opensAt: Date | null;
}
