import { newId, type Principal, type Session as SessionView } from '@caselens/contracts';
import type { Database, Executor, Transaction } from '@caselens/db';

import { AppError, notFound } from '../../platform/errors';
import { addLogFields } from '../../platform/logging';
import type { CasesService } from '../cases';
import { createSessionsRepository, type SessionRow } from './repository';

export type Session = SessionView & Pick<SessionRow, 'organizationId' | 'createdBy'>;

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
  { cases }: { cases: Pick<CasesService, 'existsInOrganization' | 'getVisible'> },
) {
  const repository = createSessionsRepository(db);

  const lockSession = async (
    tx: Transaction,
    organizationId: string,
    sessionId: string,
  ): Promise<number> => {
    const lastSeq = await repository.lockLastSeq(tx, organizationId, sessionId);
    if (lastSeq === undefined) throw notFound('Session');
    return lastSeq;
  };

  /** How feature code opens a transaction that writes session state (ADR 0011, lock order). */
  const inLockedTransaction = <T>(
    organizationId: string,
    sessionId: string,
    work: (tx: Transaction) => Promise<T>,
  ): Promise<T> =>
    db.transaction(async (tx) => {
      await lockSession(tx, organizationId, sessionId);
      return work(tx);
    });

  const getSessionForOrg = async (
    organizationId: string,
    sessionId: string,
    executor?: Executor,
  ): Promise<Session> => {
    const row = await repository.findById(organizationId, sessionId, executor);
    if (!row) throw notFound('Session');
    return toSession(row);
  };

  const getOrCreateSession = async (
    organizationId: string,
    caseId: string,
    userId: string,
  ): Promise<Session> => {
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
  };

  return {
    getOrCreateSession,

    async openForCase(principal: Principal, caseId: string): Promise<Session> {
      await cases.getVisible(principal, caseId);
      const session = await getOrCreateSession(principal.organizationId, caseId, principal.userId);
      addLogFields({ sessionId: session.id });
      return session;
    },

    lockSession,
    inLockedTransaction,
    getSessionForOrg,

    async getVisibleSession(principal: Principal, sessionId: string): Promise<Session> {
      const session = await getSessionForOrg(principal.organizationId, sessionId);
      try {
        await cases.getVisible(principal, session.caseId);
      } catch (error) {
        if (error instanceof AppError && error.code === 'not_found') throw notFound('Session');
        throw error;
      }
      addLogFields({ sessionId: session.id });
      return session;
    },

    async reserveNextSeq(tx: Transaction, organizationId: string, sessionId: string) {
      const seq = (await lockSession(tx, organizationId, sessionId)) + 1;
      await repository.setLastSeq(tx, organizationId, sessionId, seq);
      return seq;
    },
  };
}

export type SessionsService = ReturnType<typeof createSessionsService>;
