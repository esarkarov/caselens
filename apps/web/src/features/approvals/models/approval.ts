import type { ActionRecord } from '@caselens/contracts';

/** The approval that an action has or had to wait for. */
export type Approval = NonNullable<ActionRecord['approval']>;
