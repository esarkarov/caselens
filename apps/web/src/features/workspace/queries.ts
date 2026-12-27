import {
  CaseSessionResponse,
  DatasetRowsPage,
  LogResponse,
  RunResponse,
  SessionSnapshot,
  StartRunResponse,
  type Interaction,
  type LogEntry,
  type StartRunRequest,
} from '@caselens/contracts';
import { queryOptions, useMutation, type QueryClient } from '@tanstack/react-query';

import { apiGet, apiSend } from '@/shared/api-client';

export const workspaceKeys = {
  session: (caseId: string) => ['workspace', 'session', caseId] as const,
  snapshot: (sessionId: string) => ['workspace', 'snapshot', sessionId] as const,
  log: (sessionId: string, rev: number, decided: readonly string[]) =>
    ['workspace', 'log', sessionId, rev, decided] as const,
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

const LOG_PAGE = 200;
const MAX_LOG_PAGES = 20;

/** Every event of the session in order, or null when there are more than are read here. */
async function readLog(sessionId: string, signal: AbortSignal): Promise<LogEntry[] | null> {
  const entries: LogEntry[] = [];
  let after: number | null = 0;
  for (let page = 0; page < MAX_LOG_PAGES; page += 1) {
    const answer: LogResponse = await apiGet(
      `/sessions/${encodeURIComponent(sessionId)}/log?after=${String(after)}&limit=${String(LOG_PAGE)}`,
      LogResponse,
      { signal },
    );
    entries.push(...answer.entries);
    after = answer.nextAfter;
    if (after === null) return entries;
  }
  return null;
}

/** The log as it is once the view has `rev` and the `decided` actions are settled. */
export const sessionLogQuery = (sessionId: string, rev: number, decided: readonly string[]) =>
  queryOptions({
    queryKey: workspaceKeys.log(sessionId, rev, decided),
    queryFn: ({ signal }) => readLog(sessionId, signal),
    staleTime: Infinity,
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
