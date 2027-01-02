import { MeResponse } from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { httpClient } from '@/shared/api';

export const personKeys = {
  me: () => ['navigation', 'me'] as const,
};

/** Called directly, it goes past the query cache: no retry, no shared request, nothing kept. */
export const readMe = (signal?: AbortSignal): Promise<MeResponse> =>
  httpClient.get('/me', MeResponse, signal === undefined ? {} : { signal });

export const meQuery = () =>
  queryOptions({
    queryKey: personKeys.me(),
    queryFn: ({ signal }) => readMe(signal),
  });
