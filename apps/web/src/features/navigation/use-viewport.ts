'use client';

import { useSyncExternalStore } from 'react';

/** The widths of `globals.css`: the drawer below 64rem, the default rail below 85rem. */
export type Viewport = 'phone' | 'desktop' | 'wide';

const DESKTOP = '(width >= 64rem)';
const WIDE = '(width >= 85rem)';

const queries = (): MediaQueryList[] =>
  typeof globalThis.matchMedia === 'function'
    ? [globalThis.matchMedia(DESKTOP), globalThis.matchMedia(WIDE)]
    : [];

function subscribe(changed: () => void): () => void {
  const lists = queries();
  for (const list of lists) list.addEventListener('change', changed);
  return () => {
    for (const list of lists) list.removeEventListener('change', changed);
  };
}

function current(): Viewport | null {
  const [desktop, wide] = queries();
  if (!desktop || !wide) return null;
  if (wide.matches) return 'wide';
  return desktop.matches ? 'desktop' : 'phone';
}

/** `null` on the server and where the browser cannot tell; CSS has already drawn the right size. */
export const useViewport = (): Viewport | null =>
  useSyncExternalStore(subscribe, current, () => null);
