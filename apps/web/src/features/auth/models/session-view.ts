import type { SessionEndReason } from './session-end-reason';

/** What stands in place of the signed-in pages, or that they are shown. */
export type SessionView =
  | { readonly kind: 'shown' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'unverified' }
  | { readonly kind: 'ended'; readonly reason: SessionEndReason };
