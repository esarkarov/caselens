'use client';

import { useEffect, useState } from 'react';

const SLOW_AFTER_MS = 10_000;

/**
 * Whether a request still has no answer after a while. No request has a time limit, so a dialog
 * that is locked for one opens again then. Each new request starts the time anew.
 */
export function useIsSlow(pending: boolean): boolean {
  const [slow, setSlow] = useState(false);
  if (!pending && slow) setSlow(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      setSlow(true);
    }, SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [pending]);
  return pending && slow;
}
