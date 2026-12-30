import type { ActionRequest } from '@caselens/contracts';

import type { Pending } from './pending-request';

/** A request before its id is settled: the id of an earlier try of the same request is kept. */
export type CommandDraft =
  | {
      readonly route: 'action';
      readonly body: Omit<ActionRequest, 'idempotencyKey'>;
      readonly offerKey: string;
      readonly summary: string | null;
    }
  | Extract<Pending, { readonly route: 'agent' }>;
