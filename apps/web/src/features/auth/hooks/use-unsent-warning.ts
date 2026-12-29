'use client';

import { useEffect } from 'react';

import { useSessionControl } from './use-session-control';

/** While `unsent` is true, a sign-out asks first. */
export function useUnsentWarning(unsent: boolean): void {
  const { holdUnsent } = useSessionControl();
  useEffect(() => (unsent ? holdUnsent() : undefined), [unsent, holdUnsent]);
}
