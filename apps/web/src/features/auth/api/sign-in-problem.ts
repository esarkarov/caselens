import { ApiError, isRateLimited } from '@/shared/api';
import { describeWaitingTime } from '@/shared/utils/waiting-time';

export interface SignInProblem {
  /** `credentials` when the person has to change what they typed. */
  readonly about: 'credentials' | 'elsewhere';
  readonly text: string;
}

const OTHER = 'Sign-in failed. Try again.';

const elsewhere = (text: string): SignInProblem => ({ about: 'elsewhere', text });

/** The words of `requireAllowedOrigin` in `apps/api/src/platform/http`; no other answer has them. */
const isAddressRefused = (error: ApiError): boolean => {
  if (error.status !== 403 || error.code !== 'forbidden') return false;
  const { body } = error;
  const envelope = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
  return (
    typeof envelope === 'object' &&
    envelope !== null &&
    'message' in envelope &&
    envelope.message === 'Origin not allowed'
  );
};

/** Better Auth answers a wrong password and an unknown email alike, with this code. */
const isWrongEmailOrPassword = ({ status, body }: ApiError): boolean =>
  status === 401 &&
  typeof body === 'object' &&
  body !== null &&
  'code' in body &&
  body.code === 'INVALID_EMAIL_OR_PASSWORD';

/**
 * Why a sign-in failed, only as far as the answer proves it. `pageOrigin` is the page's own
 * address from the browser; the address that the server accepts is not known here.
 */
export function signInProblem(error: unknown, pageOrigin: string): SignInProblem {
  if (error instanceof TypeError) {
    return elsewhere('No connection to the server. Check your network and try again.');
  }
  if (!(error instanceof ApiError)) return elsewhere(OTHER);
  if (isWrongEmailOrPassword(error)) {
    return { about: 'credentials', text: 'Email or password is not correct.' };
  }
  if (isAddressRefused(error)) {
    return elsewhere(
      `Sign-in is not accepted from this address: ${pageOrigin}. Open CaseLens at the address you were given.`,
    );
  }
  if (isRateLimited(error)) {
    const wait =
      error.retryAfterSeconds === null ? null : describeWaitingTime(error.retryAfterSeconds);
    return elsewhere(
      `Too many attempts. ${wait === null ? 'Wait a moment and try again' : `Try again ${wait}`}.`,
    );
  }
  if (error.status >= 500) {
    return elsewhere('CaseLens cannot sign you in right now. Try again in a moment.');
  }
  return elsewhere(OTHER);
}
