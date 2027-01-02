import { ListPoliciesResponse, PolicyVersionDetail, type PolicyClause } from '@caselens/contracts';
import { queryOptions, type QueryClient } from '@tanstack/react-query';

import { httpClient } from '@/shared/api';

/** The values are those the workspace used before this feature, so cached reads still match. */
export const policyKeys = {
  list: () => ['workspace', 'policies'] as const,
  version: (versionId: string) => ['workspace', 'policies', versionId] as const,
};

export const policiesQuery = () =>
  queryOptions({
    queryKey: policyKeys.list(),
    queryFn: ({ signal }) => httpClient.get('/policies', ListPoliciesResponse, { signal }),
  });

export const policyVersionQuery = (versionId: string) =>
  queryOptions({
    queryKey: policyKeys.version(versionId),
    queryFn: ({ signal }) =>
      httpClient.get(`/policies/${encodeURIComponent(versionId)}`, PolicyVersionDetail, { signal }),
  });

/** Surfaces cite a clause by id only, so the active version is searched first, then the rest. */
export async function findPolicyClause(
  client: QueryClient,
  clauseId: string,
): Promise<PolicyClause | null> {
  const { items } = await client.query(policiesQuery());
  const newestFirst = [...items].sort(
    (a, b) => Number(b.status === 'active') - Number(a.status === 'active'),
  );
  for (const version of newestFirst) {
    const detail = await client.query(policyVersionQuery(version.id));
    const clause = detail.clauses.find((candidate) => candidate.id === clauseId);
    if (clause) return clause;
  }
  return null;
}
