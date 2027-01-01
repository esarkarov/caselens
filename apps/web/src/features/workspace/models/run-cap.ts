/** `other_runs`: only the runs that are still working stand in the way. */
export type RunCap = 'daily_runs' | 'monthly_spend' | 'other_runs';

export interface RunCapReached {
  readonly cap: RunCap;
  /** When runs can start again, from `Retry-After`; `null` when the server did not say. */
  readonly opensAt: Date | null;
}
