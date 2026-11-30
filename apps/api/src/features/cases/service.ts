import type { Case, ListCasesQuery, ListCasesResponse, Principal } from '@caselens/contracts';
import type { Database } from '@caselens/db';
import { z } from 'zod';

import { forbidden, notFound } from '../../platform/errors';
import { decodeCursor, encodeCursor } from '../../platform/http';
import { createCasesRepository, type CaseRow } from './repository';

const CaseCursor = z.object({ createdAt: z.iso.datetime(), id: z.string().min(1) });

function toCase(row: CaseRow): Case {
  return {
    id: row.id,
    externalRef: row.externalRef,
    type: row.type,
    status: row.status,
    assigneeUserId: row.assigneeUserId,
    orderRef: row.orderRef,
    customerRef: row.customerRef,
    subject: row.subject,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function assertCanWorkCases(principal: Principal): void {
  if (principal.role === 'admin') throw forbidden('Admins have no case access');
}

function canSee(principal: Principal, row: Pick<CaseRow, 'assigneeUserId'>): boolean {
  return principal.role !== 'tier1' || row.assigneeUserId === principal.userId;
}

export function createCasesService(db: Database) {
  const repository = createCasesRepository(db);

  return {
    async list(principal: Principal, query: ListCasesQuery): Promise<ListCasesResponse> {
      assertCanWorkCases(principal);
      let assigneeUserId = query.assignee;
      if (principal.role === 'tier1') {
        if (assigneeUserId !== undefined && assigneeUserId !== principal.userId) {
          return { items: [], nextCursor: null };
        }
        assigneeUserId = principal.userId;
      }
      const cursor =
        query.cursor === undefined ? undefined : decodeCursor(CaseCursor, query.cursor);
      const rows = await repository.list(principal.organizationId, {
        status: query.status,
        type: query.type,
        assigneeUserId,
        after: cursor && { createdAt: new Date(cursor.createdAt), id: cursor.id },
        limit: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      const nextCursor =
        rows.length > query.limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null;
      return { items: page.map(toCase), nextCursor };
    },

    async getVisible(principal: Principal, caseId: string): Promise<Case> {
      assertCanWorkCases(principal);
      const row = await repository.findById(principal.organizationId, caseId);
      if (!row || !canSee(principal, row)) throw notFound('Case');
      return toCase(row);
    },

    async existsInOrganization(organizationId: string, caseId: string): Promise<boolean> {
      return (await repository.findById(organizationId, caseId)) !== undefined;
    },
  };
}

export type CasesService = ReturnType<typeof createCasesService>;
