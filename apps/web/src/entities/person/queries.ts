import { MeResponse } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';

import { apiGet } from '@/shared/api-client';

export const navigationKeys = {
  me: () => ['navigation', 'me'] as const,
};

export const useMe = () =>
  useQuery({
    queryKey: navigationKeys.me(),
    queryFn: ({ signal }) => apiGet('/me', MeResponse, { signal }),
  });
