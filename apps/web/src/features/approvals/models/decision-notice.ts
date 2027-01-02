import type { ApprovalItem } from '@caselens/contracts';

import type { DecisionOutcome } from './decision-outcome';

export interface DecisionNotice {
  /** Grows with every notice, so the same outcome twice is still announced. */
  readonly id: number;
  readonly outcome: DecisionOutcome;
  readonly approvalRequest: ApprovalItem;
  /** The reason typed for a rejection, kept here only until the next decision. */
  readonly typedReason: string | null;
}
