import { useQuery } from '@tanstack/react-query';

import { caseQuery, casesQuery } from '../api/cases';

export const useCases = (assignee: string | null, enabled = true) =>
  useQuery({ ...casesQuery(assignee), enabled });

export const useCase = (caseId: string) => useQuery(caseQuery(caseId));
