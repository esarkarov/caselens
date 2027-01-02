import { useQuery } from '@tanstack/react-query';

import { meQuery } from '../api/me';

export function useSignedInPersonQuery() {
  return useQuery(meQuery());
}
