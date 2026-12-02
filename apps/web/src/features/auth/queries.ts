import { useMutation, useQueryClient } from '@tanstack/react-query';

import { apiSend } from '@/shared/api-client';

export interface Credentials {
  readonly email: string;
  readonly password: string;
}

// Better Auth owns the response; the app only needs the session cookie it sets.
const ignored = { parse: () => null };

export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (credentials: Credentials) =>
      apiSend('POST', '/auth/sign-in/email', credentials, ignored),
    onSuccess: () => {
      // Nothing cached for a previous viewer may survive.
      client.clear();
    },
  });
}
