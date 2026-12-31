/** A read that asking again would answer the same: refused for the role, or nothing at the address. */
export const isFinalAnswer = (error: unknown): boolean =>
  error instanceof Error &&
  'status' in error &&
  (error.status === 400 || error.status === 403 || error.status === 404);
