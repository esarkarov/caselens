/** A `401`: the session has ended. Read by shape, so the root-layout chain can use it. */
export const isUnauthenticated = (error: unknown): boolean =>
  error instanceof Error && 'status' in error && error.status === 401;
