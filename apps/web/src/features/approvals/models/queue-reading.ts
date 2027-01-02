import type { ListApprovalsResponse } from '@caselens/contracts';

import type { LoadProblem } from './load-problem';

/** What the reads of one tab brought so far. */
export interface QueueReading {
  /** The last answer, kept when a later read fails. */
  readonly approvalsPage: ListApprovalsResponse | undefined;
  readonly problem: LoadProblem | null;
  /**
   * The time of the last answer, failed ones included. It decides whether a request has expired:
   * each poll moves it on, so an expired request loses its controls.
   */
  readonly readAt: number;
}
