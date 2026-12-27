'use client';

import { useSyncExternalStore } from 'react';

/** Where a table turns into a list, a member table into cards, and two columns into tabs. */
export type PageWidth = '640px' | '760px' | '64rem';

function storeFor(width: PageWidth) {
  const query = (): MediaQueryList | null =>
    typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia(`(width >= ${width})`)
      : null;
  return {
    subscribe: (changed: () => void) => {
      const list = query();
      list?.addEventListener('change', changed);
      return () => {
        list?.removeEventListener('change', changed);
      };
    },
    matches: () => query()?.matches ?? true,
  };
}

const STORES: Readonly<Record<PageWidth, ReturnType<typeof storeFor>>> = {
  '640px': storeFor('640px'),
  '760px': storeFor('760px'),
  '64rem': storeFor('64rem'),
};

/**
 * Whether the page is at least this wide. For content that is read in the browser, so the server
 * draws neither shape and nothing changes after the first frame.
 */
export const useMinWidth = (width: PageWidth): boolean =>
  useSyncExternalStore(STORES[width].subscribe, STORES[width].matches, () => true);
