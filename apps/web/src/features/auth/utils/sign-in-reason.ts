export const SIGN_IN_PATH = '/sign-in';

/** Why the person is on the sign-in page. Only these values show anything; none is ever printed. */
const NOTICES: ReadonlyMap<string, string> = new Map([
  ['ended', 'Your session ended. Sign in to continue. Text you had not sent was not kept.'],
  ['signed-out', 'You are signed out.'],
]);

export const signInAfter = (reason: 'ended' | 'signed_out' | 'not_signed_in'): string =>
  reason === 'not_signed_in'
    ? SIGN_IN_PATH
    : `${SIGN_IN_PATH}?reason=${reason === 'ended' ? 'ended' : 'signed-out'}`;

export const signInNotice = (value: unknown): string | null =>
  typeof value === 'string' ? (NOTICES.get(value) ?? null) : null;
