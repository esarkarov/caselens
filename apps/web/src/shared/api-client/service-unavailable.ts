export type Unavailable = 'reported' | 'unconfirmed';

const GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

/**
 * A `502`, `503` or `504`: `reported` when the API said so in its own error body, `unconfirmed`
 * when the answer has no such body, as from a proxy or a server that is closing. Read by code and
 * shape, never by message.
 */
export function unavailableOf(error: unknown): Unavailable | null {
  if (!(error instanceof Error) || !('status' in error) || typeof error.status !== 'number') {
    return null;
  }
  if (!GATEWAY_STATUSES.has(error.status)) return null;
  const code = 'code' in error ? error.code : null;
  if (code === null) return 'unconfirmed';
  return error.status === 503 && code === 'service_unavailable' ? 'reported' : null;
}
