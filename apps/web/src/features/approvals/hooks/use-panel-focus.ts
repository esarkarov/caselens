import { useEffect, useRef, type FocusEvent } from 'react';

/**
 * A request that leaves the list, or "Try again" when a poll succeeds, takes the focus inside it
 * along; the panel takes it over.
 */
export function usePanelFocus() {
  const panelRef = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);

  // No dependency list: only a look after every drawing notices that the focused element has gone.
  useEffect(() => {
    if (focused.current?.isConnected !== false) return;
    focused.current = null;
    if (document.activeElement === document.body) panelRef.current?.focus();
  });

  return {
    panelRef,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      focused.current = event.target;
    },
    onBlur: () => {
      focused.current = null;
    },
  };
}
