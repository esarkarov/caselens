import type { RunCapReached } from './run-cap';

export type RunCommand = 'start' | 'retry' | 'cancel';

/** Why a start, a retry or a cancel of a run did not go through, or what is not known of it. */
export type RunCommandProblem =
  | { readonly kind: 'run_cap'; readonly reached: RunCapReached }
  | { readonly kind: 'rate_limited'; readonly wait: string }
  | { readonly kind: 'prices_not_set' }
  | { readonly kind: 'unavailable_not_started' }
  | { readonly kind: 'result_not_known' }
  | { readonly kind: 'run_changed' }
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'not_verified' }
  | { readonly kind: 'server_error' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'unreached' };
