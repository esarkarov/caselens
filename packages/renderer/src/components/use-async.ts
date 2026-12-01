import { useEffect, useState } from 'react';

export type AsyncState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'success'; readonly value: T };

export function useAsync<T>(load: () => Promise<T>): AsyncState<T> {
  const [settled, setSettled] = useState<{
    readonly load: () => Promise<T>;
    readonly state: AsyncState<T>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(load)
      .then(
        (value) => {
          if (active) setSettled({ load, state: { status: 'success', value } });
        },
        () => {
          if (active) setSettled({ load, state: { status: 'error' } });
        },
      );
    return () => {
      active = false;
    };
  }, [load]);

  return settled?.load === load ? settled.state : { status: 'loading' };
}
