import { useSyncExternalStore } from 'react';

const MOVED = 'fake-address-moved';

/**
 * The test double for the browser's address: like Next.js, `useSearchParams` follows
 * `history.pushState`, `history.replaceState` and Back.
 */
export function fakeNavigation() {
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (...change) => {
      original(...change);
      window.dispatchEvent(new Event(MOVED));
    };
  }
  const subscribe = (changed: () => void) => {
    window.addEventListener(MOVED, changed);
    window.addEventListener('popstate', changed);
    return () => {
      window.removeEventListener(MOVED, changed);
      window.removeEventListener('popstate', changed);
    };
  };
  return {
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)),
  };
}
