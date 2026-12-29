import { useMutation } from '@tanstack/react-query';

import { authKeys, signOut } from '../api/auth';

export function useSignOut(onSignedOut: () => void) {
  return useMutation({
    mutationKey: authKeys.signOut(),
    mutationFn: signOut,
    onSuccess: onSignedOut,
  });
}
