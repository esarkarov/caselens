/** The API's words for a refused CSRF token; they do not say which part failed. */
const NOT_VERIFIED = 'The request could not be verified. Reload the page and try again.';

/**
 * Whether the API refused a mutation's CSRF token. Only a reload helps, so the screen says that;
 * nothing sends the request again. It reads the error by shape, without Axios or Zod.
 */
export function isRequestNotVerified(error: unknown): boolean {
  if (!(error instanceof Error) || !('status' in error) || error.status !== 403) return false;
  const body = 'body' in error ? error.body : null;
  if (typeof body !== 'object' || body === null || !('error' in body)) return false;
  const envelope = body.error;
  return (
    typeof envelope === 'object' &&
    envelope !== null &&
    'code' in envelope &&
    envelope.code === 'forbidden' &&
    'message' in envelope &&
    envelope.message === NOT_VERIFIED
  );
}
