/** A read that failed, and how to ask for it again. */
export interface LoadProblem {
  readonly error: unknown;
  readonly onRetry: () => void;
  /** A person asked again, and the list that is still there waits for the answer. */
  readonly retrying?: boolean;
}
