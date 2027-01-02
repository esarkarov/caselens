import { Case, ListCasesResponse, PAGE_LIMIT_MAX } from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { httpClient } from '@/shared/api';

export const caseKeys = {
  list: (assignee: string | null) => ['cases', 'list', { assignee }] as const,
  detail: (caseId: string) => ['cases', 'detail', caseId] as const,
};

/** `assignee` narrows the list on the server; `null` asks for every case the role can see. */
export const casesQuery = (assignee: string | null) =>
  queryOptions({
    queryKey: caseKeys.list(assignee),
    queryFn: ({ signal }) => {
      const search = new URLSearchParams({ limit: String(PAGE_LIMIT_MAX) });
      if (assignee !== null) search.set('assignee', assignee);
      return httpClient.get(`/cases?${search.toString()}`, ListCasesResponse, { signal });
    },
  });

export const caseQuery = (caseId: string) =>
  queryOptions({
    queryKey: caseKeys.detail(caseId),
    queryFn: ({ signal }) =>
      httpClient.get(`/cases/${encodeURIComponent(caseId)}`, Case, { signal }),
  });
