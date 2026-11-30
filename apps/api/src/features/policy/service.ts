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

    async getRefundLimitMinor(organizationId: string, role: Role): Promise<number> {
      const row = await repository.findActiveVersion(organizationId);
      return row ? row.limits.refundApprovalLimitMinor[role] : 0;
    },
  };
}

export type PolicyService = ReturnType<typeof createPolicyService>;
