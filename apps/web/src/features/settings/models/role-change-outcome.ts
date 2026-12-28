import type { Member } from '@caselens/contracts';

export type RoleChangeOutcome =
  | { readonly kind: 'sending' }
  | { readonly kind: 'changed'; readonly member: Member }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not_verified' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'conflict'; readonly reason: string | null }
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'rate_limited'; readonly wait: string }
  | { readonly kind: 'failed' };
