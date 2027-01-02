import { useQuery } from '@tanstack/react-query';

import { policiesQuery } from '../api/policies';

export function usePoliciesQuery() {
  return useQuery(policiesQuery());
}
