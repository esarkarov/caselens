import {
  CaseSessionResponse,
  DatasetRowsPage,
  RunResponse,
  SessionSnapshot,
  StartRunResponse,
  type Interaction,
  type StartRunRequest,
} from '@caselens/contracts';
import { queryOptions, useMutation, type QueryClient } from '@tanstack/react-query';

import { apiGet, apiSend } from '@/shared/api-client';

export const workspaceKeys = {
  session: (caseId: string) => ['workspace', 'session', caseId] as const,
  snapshot: (sessionId: string) => ['workspace', 'snapshot', sessionId] as const,
  datasetPage: (sessionId: string, datasetId: string, cursor: string | null, limit: number) =>
    ['workspace', 'dataset', sessionId, datasetId, cursor, limit] as const,
};

export const sessionQuery = (caseId: string) =>
  queryOptions({
    queryKey: workspaceKeys.session(caseId),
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

export const snapshotQuery = (sessionId: string) =>
  queryOptions({
    queryKey: workspaceKeys.snapshot(sessionId),
    queryFn: ({ signal }) =>
      apiGet(`/sessions/${encodeURIComponent(sessionId)}/snapshot`, SessionSnapshot, { signal }),
  });

export const useStartRun = (sessionId: string) =>
  useMutation({
    mutationFn: (body: StartRunRequest) =>
      apiSend(
        'POST',
        `/sessions/${encodeURIComponent(sessionId)}/messages`,
        body,
        StartRunResponse,
      ),
  });

export const sendInteraction = (sessionId: string, interaction: Interaction) =>
  apiSend(
    'POST',
    `/sessions/${encodeURIComponent(sessionId)}/interactions`,
    interaction,
    StartRunResponse,
  );

export const useCancelRun = () =>
  useMutation({
    mutationFn: (runId: string) =>
      apiSend('POST', `/runs/${encodeURIComponent(runId)}/cancel`, undefined, RunResponse),
  });

export const useRetryRun = () =>
  useMutation({
    mutationFn: (runId: string) =>
      apiSend('POST', `/runs/${encodeURIComponent(runId)}/retry`, undefined, RunResponse),
  });

export function loadDatasetPage(
  client: QueryClient,
  sessionId: string,
  datasetId: string,
  cursor: string | null,
  limit: number,
): Promise<DatasetRowsPage> {
  const search = new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) });
  return client.query({
    queryKey: workspaceKeys.datasetPage(sessionId, datasetId, cursor, limit),
    queryFn: () =>
      apiGet(
        `/sessions/${encodeURIComponent(sessionId)}/datasets/${encodeURIComponent(datasetId)}?${search.toString()}`,
        DatasetRowsPage,
      ),
  });
}
