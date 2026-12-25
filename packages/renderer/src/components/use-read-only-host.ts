import { useCallback, useState } from 'react';

/**
 * Whether the host has disabled every control around the view, as the replay does. A button that
 * would open something can't be used there, so nothing may stay behind it.
 */
export function useReadOnlyHost(): readonly [
  readOnly: boolean,
  ref: (control: HTMLElement | null) => void,
] {
  const [readOnly, setReadOnly] = useState(false);
  const ref = useCallback((control: HTMLElement | null) => {
    if (control !== null && control.closest('fieldset:disabled') !== null) setReadOnly(true);
  }, []);
  return [readOnly, ref];
}
