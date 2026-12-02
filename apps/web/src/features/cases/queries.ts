import { Case, ListCasesResponse, PAGE_LIMIT_MAX } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';

import { apiGet } from '@/shared/api-client';

export const caseKeys = {
  list: () => ['cases', 'list'] as const,
  detail: (caseId: string) => ['cases', 'detail', caseId] as const,
};

export const useCases = () =>
  useQuery({
    queryKey: caseKeys.list(),
    queryFn: ({ signal }) =>
      apiGet(`/cases?limit=${String(PAGE_LIMIT_MAX)}`, ListCasesResponse, { signal }),
  });

export const useCase = (caseId: string) =>
  useQuery({
    queryKey: caseKeys.detail(caseId),
    queryFn: ({ signal }) => apiGet(`/cases/${encodeURIComponent(caseId)}`, Case, { signal }),
  });
