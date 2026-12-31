import type { DenialReason } from '@caselens/contracts';

export type DecisionOutcome =
  | { readonly kind: 'sending' }
  | { readonly kind: 'executed' }
  | { readonly kind: 'executing' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'denied'; readonly reason: DenialReason | null }
  | { readonly kind: 'self_approval' }
  | { readonly kind: 'approver_limit' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not_verified' }
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'invalid' }
  | {
      readonly kind: 'already_decided';
      readonly decision: 'approved' | 'rejected';
      readonly by: string | null;
    }
  | { readonly kind: 'expired' }
  | { readonly kind: 'closed' }
  | { readonly kind: 'not_decidable' }
  | { readonly kind: 'rate_limited'; readonly wait: string }
  | { readonly kind: 'result_not_known' }
  | { readonly kind: 'server_error' }
  | { readonly kind: 'unexpected' }
  | { readonly kind: 'unreached' };
