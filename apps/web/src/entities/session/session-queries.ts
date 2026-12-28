import {
  CaseSessionResponse,
  DatasetRowsPage,
  LogResponse,
  SessionActionsResponse,
} from '@caselens/contracts';
import { queryOptions, type QueryClient } from '@tanstack/react-query';

import { apiGet, apiSend } from '@/shared/api-client';

export const sessionKeys = {
  session: (caseId: string) => ['workspace', 'session', caseId] as const,
  datasetPage: (sessionId: string, datasetId: string, cursor: string | null, limit: number) =>
    ['workspace', 'dataset', sessionId, datasetId, cursor, limit] as const,
};

export const actionKeys = {
  session: (sessionId: string) => ['workspace', 'actions', sessionId] as const,
};

export const sessionQuery = (caseId: string) =>
  queryOptions({
    queryKey: sessionKeys.session(caseId),
    // Get-or-create: repeating it returns the same session.
    queryFn: () =>
      apiSend(
        'POST',
        `/cases/${encodeURIComponent(caseId)}/session`,
        undefined,
        CaseSessionResponse,
      ),
    staleTime: Infinity,
  });

export const sessionActionsQuery = (sessionId: string) =>
  queryOptions({
    queryKey: actionKeys.session(sessionId),
    queryFn: ({ signal }) =>
      apiGet(`/sessions/${encodeURIComponent(sessionId)}/actions`, SessionActionsResponse, {
        signal,
      }),
  });

const LOG_PAGE = 200;

/** One page of the session's log: the events after `after`, oldest first. */
export const readLogPage = (
  sessionId: string,
  after: number,
  signal: AbortSignal,
): Promise<LogResponse> =>
  apiGet(
    `/sessions/${encodeURIComponent(sessionId)}/log?after=${String(after)}&limit=${String(LOG_PAGE)}`,
    LogResponse,
    { signal },
  );

export function loadDatasetPage(
  client: QueryClient,
  sessionId: string,
  datasetId: string,
  cursor: string | null,
  limit: number,
): Promise<DatasetRowsPage> {
  const search = new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) });
  return client.query({
    queryKey: sessionKeys.datasetPage(sessionId, datasetId, cursor, limit),
    queryFn: () =>
      apiGet(
        `/sessions/${encodeURIComponent(sessionId)}/datasets/${encodeURIComponent(datasetId)}?${search.toString()}`,
        DatasetRowsPage,
      ),
  });
}
