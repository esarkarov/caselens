import { useEffect, useRef, type FocusEvent } from 'react';

export function usePanelFocus() {
  const panelRef = useRef<HTMLDivElement>(null);
  const focusedElement = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const hasFocusedElementLeft = focusedElement.current?.isConnected === false;
    if (!hasFocusedElementLeft) return;

    focusedElement.current = null;
    if (document.activeElement === document.body) panelRef.current?.focus();
  });

  function handleFocus(event: FocusEvent<HTMLElement>) {
    focusedElement.current = event.target;
  }

  function handleBlur() {
    focusedElement.current = null;
  }

  return { panelRef, handleFocus, handleBlur };
}
