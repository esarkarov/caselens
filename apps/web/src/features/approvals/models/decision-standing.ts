import type { Role } from '@caselens/contracts';

export type ClosedReason = 'no_approval' | 'already_answered' | 'expired' | 'already_decided';

/** What this person can do with a waiting request, for the controls only: the server decides. */
export type DecisionStanding =
  | { readonly kind: 'open' }
  /** Below the needed role: any approver may still reject (ADR 0013, amendment of slice S5). */
  | { readonly kind: 'reject_only'; readonly requiredRole: Role }
  | { readonly kind: 'own'; readonly requiredRole: Role }
  | { readonly kind: 'closed'; readonly reason: ClosedReason };
