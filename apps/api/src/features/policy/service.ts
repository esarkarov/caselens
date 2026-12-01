import type {
  ListPoliciesResponse,
  PolicyVersionDetail,
  PolicyVersionSummary,
  Principal,
  Role,
} from '@caselens/contracts';
import type { Database } from '@caselens/db';

import { notFound } from '../../platform/errors';
import { createPolicyRepository, type PolicyVersionRow } from './repository';

function toSummary(row: PolicyVersionRow): PolicyVersionSummary {
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    limits: row.limits,
    createdAt: row.createdAt.toISOString(),
  };
}

const MAX_SEARCH_HITS = 5;
const MIN_TOKEN_LENGTH = 3;

function searchTokens(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((token) => token.length >= MIN_TOKEN_LENGTH);
  return [...new Set(tokens)];
}

export function createPolicyService(db: Database) {
  const repository = createPolicyRepository(db);

  const withClauses = async (
    organizationId: string,
    row: PolicyVersionRow,
  ): Promise<PolicyVersionDetail> => {
    const clauses = await repository.listClauses(organizationId, row.id);
    return {
      ...toSummary(row),
      clauses: clauses.map((clause) => ({
        id: clause.id,
        clauseKey: clause.clauseKey,
        title: clause.title,
        text: clause.text,
        appliesTo: clause.appliesTo,
      })),
    };
  };

  return {
    async list(principal: Principal): Promise<ListPoliciesResponse> {
      const rows = await repository.listVersions(principal.organizationId);
      return { items: rows.map(toSummary) };
    },

    async get(principal: Principal, versionId: string): Promise<PolicyVersionDetail> {
      const row = await repository.findVersion(principal.organizationId, versionId);
      if (!row) throw notFound('Policy version');
      return withClauses(principal.organizationId, row);
    },

    async getActiveVersion(organizationId: string): Promise<PolicyVersionDetail | null> {
      const row = await repository.findActiveVersion(organizationId);
      return row ? withClauses(organizationId, row) : null;
    },

    async searchClauses(
      organizationId: string,
      versionId: string,
      query: string,
    ): Promise<PolicyClauseHit[]> {
      const tokens = searchTokens(query);
      if (tokens.length === 0) return [];
      const clauses = await repository.listClauses(organizationId, versionId);
      return clauses
        .map((clause) => {
          const haystack =
            `${clause.clauseKey} ${clause.title} ${clause.text} ${clause.appliesTo.join(' ')}`.toLowerCase();
          return { clause, score: tokens.filter((token) => haystack.includes(token)).length };
        })
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score || a.clause.clauseKey.localeCompare(b.clause.clauseKey))
        .slice(0, MAX_SEARCH_HITS)
        .map(({ clause }) => ({
          clauseId: clause.id,
          clauseKey: clause.clauseKey,
          title: clause.title,
          text: clause.text,
        }));
    },

    async getRefundLimitMinor(organizationId: string, role: Role): Promise<number> {
      const row = await repository.findActiveVersion(organizationId);
      return row ? row.limits.refundApprovalLimitMinor[role] : 0;
    },
  };
}

export interface PolicyClauseHit {
  clauseId: string;
  clauseKey: string;
  title: string;
  text: string;
}

export type PolicyService = ReturnType<typeof createPolicyService>;
