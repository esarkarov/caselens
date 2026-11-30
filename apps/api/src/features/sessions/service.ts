import { newId } from '@caselens/contracts';
import type { Database, Transaction } from '@caselens/db';

import { notFound } from '../../platform/errors';
import type { CasesService } from '../cases';
import { createSessionsRepository, type SessionRow } from './repository';

export interface Session {
  id: string;
  organizationId: string;
  caseId: string;
  status: SessionRow['status'];
  lastSeq: number;
  createdBy: string;
}

function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    organizationId: row.organizationId,
    caseId: row.caseId,
    status: row.status,
    lastSeq: row.lastSeq,
    createdBy: row.createdBy,
  };
}

export function createSessionsService(
  db: Database,
  { cases }: { cases: Pick<CasesService, 'existsInOrganization'> },
) {
  const repository = createSessionsRepository(db);

  return {
    async getOrCreateSession(
      organizationId: string,
      caseId: string,
      userId: string,
    ): Promise<Session> {
      const existing = await repository.findByCase(organizationId, caseId);
      if (existing) return toSession(existing);
      if (!(await cases.existsInOrganization(organizationId, caseId))) throw notFound('Case');
      await repository.insertIfMissing(organizationId, {
        id: newId('session'),
        caseId,
        createdBy: userId,
      });
      const created = await repository.findByCase(organizationId, caseId);
      if (!created) throw notFound('Session');
      return toSession(created);
    },

    async getSessionForOrg(organizationId: string, sessionId: string): Promise<Session> {
      const row = await repository.findById(organizationId, sessionId);
      if (!row) throw notFound('Session');
      return toSession(row);
    },

    async reserveNextSeq(tx: Transaction, organizationId: string, sessionId: string) {
      const lastSeq = await repository.lockLastSeq(tx, organizationId, sessionId);
      if (lastSeq === undefined) throw notFound('Session');
      const seq = lastSeq + 1;
      await repository.setLastSeq(tx, organizationId, sessionId, seq);
      return seq;
    },
  };
}

export type SessionsService = ReturnType<typeof createSessionsService>;
