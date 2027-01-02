import { UsageResponse, type UsageQuery } from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { httpClient } from '@/shared/api';

export const usageKeys = {
  range: (query: UsageQuery) => ['usage', query.from, query.to] as const,
};

export const usageQuery = (query: UsageQuery) =>
  queryOptions({
    queryKey: usageKeys.range(query),
    queryFn: ({ signal }) =>
      httpClient.get(`/usage?${new URLSearchParams({ ...query }).toString()}`, UsageResponse, {
        signal,
      }),
    staleTime: 0,
  });
