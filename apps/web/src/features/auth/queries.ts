import { useMutation, useQueryClient, type MutationKey } from '@tanstack/react-query';

import { apiSend, isUnauthenticated } from '@/shared/api-client';

export interface Credentials {
  readonly email: string;
  readonly password: string;
}

export const authKeys = {
  signIn: () => ['auth', 'sign-in'] as const,
  signOut: () => ['auth', 'sign-out'] as const,
};

/** A wrong password answers `401` too; the sign-in form says so, and nothing is cleared. */
export const isSignIn = (key: MutationKey | undefined): boolean =>
  key?.[0] === 'auth' && key[1] === 'sign-in';

// Better Auth owns the response; the app only needs the session cookie it sets.
const ignored = { parse: () => null };

export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: authKeys.signIn(),
    mutationFn: (credentials: Credentials) =>
      apiSend('POST', '/auth/sign-in/email', credentials, ignored),
    onSuccess: () => {
      // Nothing cached for a previous viewer may survive.
      client.clear();
    },
  });
}

/** A `2xx`, or a `401` because the session had already ended, is signed out; anything else is not. */
export function useSignOut(onSignedOut: () => void) {
  return useMutation({
    mutationKey: authKeys.signOut(),
    mutationFn: async () => {
      try {
        await apiSend('POST', '/auth/sign-out', {}, ignored);
      } catch (error) {
        if (!isUnauthenticated(error)) throw error;
      }
    },
    onSuccess: onSignedOut,
  });
}
