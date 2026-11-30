import { and, asc, desc, eq, policyClauses, policyVersions, type Database } from '@caselens/db';

export type PolicyVersionRow = typeof policyVersions.$inferSelect;
export type PolicyClauseRow = typeof policyClauses.$inferSelect;

export function createPolicyRepository(db: Database) {
  return {
    listVersions(organizationId: string): Promise<PolicyVersionRow[]> {
      return db
        .select()
        .from(policyVersions)
        .where(eq(policyVersions.organizationId, organizationId))
        .orderBy(desc(policyVersions.version));
    },

    async findVersion(
      organizationId: string,
      versionId: string,
    ): Promise<PolicyVersionRow | undefined> {
      const [row] = await db
        .select()
        .from(policyVersions)
        .where(
          and(eq(policyVersions.organizationId, organizationId), eq(policyVersions.id, versionId)),
        )
        .limit(1);
      return row;
    },

    async findActiveVersion(organizationId: string): Promise<PolicyVersionRow | undefined> {
      const [row] = await db
        .select()
        .from(policyVersions)
        .where(
          and(
            eq(policyVersions.organizationId, organizationId),
            eq(policyVersions.status, 'active'),
          ),
        )
        .limit(1);
      return row;
    },

    listClauses(organizationId: string, versionId: string): Promise<PolicyClauseRow[]> {
      return db
        .select()
        .from(policyClauses)
        .where(
          and(
            eq(policyClauses.organizationId, organizationId),
            eq(policyClauses.policyVersionId, versionId),
          ),
        )
        .orderBy(asc(policyClauses.clauseKey));
    },
  };
}
