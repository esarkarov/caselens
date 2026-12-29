import { useMutation, useQueryClient } from '@tanstack/react-query';

import { authKeys, signIn } from '../api/auth';

export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: authKeys.signIn(),
    mutationFn: signIn,
    onSuccess: () => {
      // Nothing cached for a previous viewer may survive.
      client.clear();
    },
  });
}
