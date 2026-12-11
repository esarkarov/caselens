import {
  CaseSessionResponse,
  DatasetRowsPage,
  ListPoliciesResponse,
  PolicyVersionDetail,
  RunResponse,
  SessionSnapshot,
  StartRunResponse,
  type Interaction,
  type PolicyClause,
  type StartRunRequest,
} from '@caselens/contracts';
import { queryOptions, useMutation, type QueryClient } from '@tanstack/react-query';

import { apiGet, apiSend } from '@/shared/api-client';

export const workspaceKeys = {
  session: (caseId: string) => ['workspace', 'session', caseId] as const,
  snapshot: (sessionId: string) => ['workspace', 'snapshot', sessionId] as const,
  datasetPage: (sessionId: string, datasetId: string, cursor: string | null, limit: number) =>
    ['workspace', 'dataset', sessionId, datasetId, cursor, limit] as const,
  policies: () => ['workspace', 'policies'] as const,
  policy: (versionId: string) => ['workspace', 'policies', versionId] as const,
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

/** Surfaces cite a clause by id only, so the active version is searched first, then the rest. */
export async function findPolicyClause(
  client: QueryClient,
  clauseId: string,
): Promise<PolicyClause | null> {
  const { items } = await client.query({
    queryKey: workspaceKeys.policies(),
    queryFn: () => apiGet('/policies', ListPoliciesResponse),
  });
  const newestFirst = [...items].sort(
    (a, b) => Number(b.status === 'active') - Number(a.status === 'active'),
  );
  for (const version of newestFirst) {
    const detail = await client.query({
      queryKey: workspaceKeys.policy(version.id),
      queryFn: () => apiGet(`/policies/${encodeURIComponent(version.id)}`, PolicyVersionDetail),
    });
    const clause = detail.clauses.find((candidate) => candidate.id === clauseId);
    if (clause) return clause;
  }
  return null;
}
