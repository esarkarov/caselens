import type { QueryClient } from '@tanstack/react-query';

export type SessionEndReason = 'signed_out' | 'ended' | 'user_changed';

export interface SessionEndDeps {
  readonly client: QueryClient;
  readonly closeStreams: () => void;
  /** Replaces the page content at once, before the next page loads. */
  readonly hide: (reason: SessionEndReason) => void;
  readonly leave: (reason: SessionEndReason) => void;
}

export interface SessionEnd {
  /** Safe to call any number of times: only the first call does anything. */
  readonly end: (reason: SessionEndReason) => void;
  readonly hasEnded: () => boolean;
}

/** Whatever answers after the end finds no cache to put data back into. */
function keepEmpty(client: QueryClient): void {
  const queries = client.getQueryCache();
  queries.subscribe((event) => {
    if (event.type === 'added') queries.remove(event.query);
  });
  const mutations = client.getMutationCache();
  mutations.subscribe((event) => {
    if (event.type === 'added') mutations.remove(event.mutation);
  });
}

/** The one clearing that sign-out, an ended session and another tab's sign-out all run. */
export function createSessionEnd(deps: SessionEndDeps): SessionEnd {
  let ended = false;
  return {
    end: (reason) => {
      if (ended) return;
      ended = true;
      deps.closeStreams();
      void deps.client.cancelQueries();
      deps.client.clear();
      keepEmpty(deps.client);
      deps.hide(reason);
      deps.leave(reason);
    },
    hasEnded: () => ended,
  };
}
