import { useCallback, useState } from 'react';

import { useHost } from '../context';

/**
 * What a component has sent and waits for. The host hands in a new `describeAction` once it has
 * an answer; what was sent is forgotten then, and everything a person typed stays.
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
