import { MeResponse } from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { apiGet } from '@/shared/api-client';

export const personKeys = {
  me: () => ['navigation', 'me'] as const,
};

/** Called directly, it goes past the query cache: no retry, no shared request, nothing kept. */
export const readMe = (signal?: AbortSignal): Promise<MeResponse> =>
  apiGet('/me', MeResponse, signal === undefined ? {} : { signal });

export const meQuery = () =>
  queryOptions({
    queryKey: personKeys.me(),
    queryFn: ({ signal }) => readMe(signal),
  });
