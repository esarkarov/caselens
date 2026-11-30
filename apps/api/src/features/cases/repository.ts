import type { CaseStatus, CaseType } from '@caselens/contracts';
import { and, cases, desc, eq, sql, type Database, type SQL } from '@caselens/db';

export type CaseRow = typeof cases.$inferSelect;

export interface CaseListFilter {
  status?: CaseStatus | undefined;
  type?: CaseType | undefined;
  assigneeUserId?: string | undefined;
  after?: { createdAt: Date; id: string } | undefined;
  limit: number;
}

export function createCasesRepository(db: Database) {
  return {
    list(organizationId: string, filter: CaseListFilter): Promise<CaseRow[]> {
      const conditions: SQL[] = [eq(cases.organizationId, organizationId)];
      if (filter.status) conditions.push(eq(cases.status, filter.status));
      if (filter.type) conditions.push(eq(cases.type, filter.type));
      if (filter.assigneeUserId) conditions.push(eq(cases.assigneeUserId, filter.assigneeUserId));
      if (filter.after) {
        conditions.push(
          sql`(${cases.createdAt}, ${cases.id}) < (${filter.after.createdAt}, ${filter.after.id})`,
        );
      }
      return db
        .select()
        .from(cases)
        .where(and(...conditions))
        .orderBy(desc(cases.createdAt), desc(cases.id))
        .limit(filter.limit);
    },

    async findById(organizationId: string, caseId: string): Promise<CaseRow | undefined> {
      const [row] = await db
        .select()
        .from(cases)
        .where(and(eq(cases.organizationId, organizationId), eq(cases.id, caseId)))
        .limit(1);
      return row;
    },
  };
}
