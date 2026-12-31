import type { ActionOffer, DenialReason } from '@caselens/contracts';

import type { RunCapReached } from './run-cap';

export type OfferBlock = NonNullable<ActionOffer['blocked']> | 'answered';

export type Outcome =
  | { readonly kind: 'executed' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'pending_approval' }
  | { readonly kind: 'executing' }
  | { readonly kind: 'not_executed'; readonly status: 'rejected' | 'expired' }
  | { readonly kind: 'denied'; readonly reason: DenialReason | null }
  | { readonly kind: 'blocked'; readonly reason: OfferBlock }
  | { readonly kind: 'stale' }
  | { readonly kind: 'taken' }
  | { readonly kind: 'closed' }
  | { readonly kind: 'key_reused' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not_verified' }
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'unreached' }
  | { readonly kind: 'unavailable_not_sent' }
  | { readonly kind: 'prices_not_set' }
  | { readonly kind: 'result_not_known' }
  | { readonly kind: 'server_error' }
  | { readonly kind: 'unexpected' }
  | { readonly kind: 'rate_limited'; readonly wait: string }
  | { readonly kind: 'run_cap'; readonly reached: RunCapReached }
  | { readonly kind: 'busy' }
  | { readonly kind: 'agent_started' }
  | { readonly kind: 'agent_busy' }
  | { readonly kind: 'agent_refused' }
  | { readonly kind: 'agent_invalid' }
  | { readonly kind: 'reject_recorded' }
  | { readonly kind: 'reject_busy' }
  | { readonly kind: 'reject_forbidden' }
  /** The card's action was requested before: `why` is what the card itself says of it. */
  | { readonly kind: 'reject_settled'; readonly why: string; readonly waiting: boolean }
  | { readonly kind: 'reject_cancelled' }
  | { readonly kind: 'proposal_rejected' }
  | { readonly kind: 'reject_not_stored' };
