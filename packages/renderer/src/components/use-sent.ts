import { useCallback, useState } from 'react';

import { useHost } from '../context';

/**
 * What a card says from a click to its answer. The host may still be asking the person in a dialog,
 * which it can't tell the card, so nothing here may say that something is running.
 */
export const LOCKED = 'Nothing is done until the result is shown.';

/**
 * What a component has passed to the host and waits for. The host hands in a new `describeAction`
 * once it has an answer, or the person's "no"; what was sent is forgotten then, and everything a
 * person typed stays.
 */
export function useSent<T>(): readonly [sent: T | null, setSent: (value: T | null) => void] {
  const { describeAction } = useHost();
  const [state, setState] = useState<{
    readonly value: T | null;
    readonly under: typeof describeAction;
  } | null>(null);
  const setSent = useCallback(
    (value: T | null) => {
      setState({ value, under: describeAction });
    },
    [describeAction],
  );
  return [state?.under === describeAction ? state.value : null, setSent];
}
