'use client';

import { useSyncExternalStore } from 'react';

/** `case-list.tsx` repeats this width for the loading rows. */
const WIDE = '(width >= 760px)';

const query = (): MediaQueryList | null =>
  typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(WIDE) : null;

function subscribe(changed: () => void): () => void {
  const list = query();
  list?.addEventListener('change', changed);
  return () => {
    list?.removeEventListener('change', changed);
  };
}

/**
 * Whether the queue is a table or a list. The cases are read in the browser, so the server draws
 * neither and nothing changes shape after the first frame.
 */
export const useWideQueue = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => query()?.matches ?? true,
    () => true,
  );
