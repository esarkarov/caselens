import { and, eq, sessions, type Database, type Executor } from '@caselens/db';

export type SessionRow = typeof sessions.$inferSelect;

export function createSessionsRepository(db: Database) {
  return {
    async findById(
      organizationId: string,
      sessionId: string,
      executor: Executor = db,
    ): Promise<SessionRow | undefined> {
      const [row] = await executor
        .select()
        .from(sessions)
        .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)))
        .limit(1);
      return row;
    },

    async findByCase(organizationId: string, caseId: string): Promise<SessionRow | undefined> {
      const [row] = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.organizationId, organizationId), eq(sessions.caseId, caseId)))
        .limit(1);
      return row;
    },

    async insertIfMissing(
      organizationId: string,
      values: { id: string; caseId: string; createdBy: string },
    ): Promise<void> {
      await db
        .insert(sessions)
        .values({ ...values, organizationId, status: 'active' })
        .onConflictDoNothing({ target: sessions.caseId });
    },

    async lockLastSeq(
      executor: Executor,
      organizationId: string,
      sessionId: string,
    ): Promise<number | undefined> {
      const [row] = await executor
        .select({ lastSeq: sessions.lastSeq })
        .from(sessions)
        .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)))
        .for('update');
      return row?.lastSeq;
    },

    async setLastSeq(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      lastSeq: number,
    ): Promise<void> {
      await executor
        .update(sessions)
        .set({ lastSeq })
        .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)));
    },
  };
}
