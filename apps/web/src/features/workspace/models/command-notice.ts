import type { Outcome } from './command-outcome';

export interface CommandNotice {
  /** Grows with every notice, so the same outcome twice is still announced. */
  readonly id: number;
  readonly outcome: Outcome;
  readonly summary: string | null;
}
