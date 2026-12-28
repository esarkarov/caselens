import { MeResponse } from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { apiGet } from '@/shared/api-client';

export const navigationKeys = {
  me: () => ['navigation', 'me'] as const,
};

export const meQuery = () =>
  queryOptions({
    queryKey: navigationKeys.me(),
    queryFn: ({ signal }) => apiGet('/me', MeResponse, { signal }),
  });
