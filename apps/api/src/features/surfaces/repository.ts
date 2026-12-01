import type { Surface } from '@caselens/contracts';
import { and, eq, sql, surfaces, type Executor } from '@caselens/db';

export type SurfaceRow = typeof surfaces.$inferSelect;

export function createSurfacesRepository() {
  const where = (organizationId: string, sessionId: string) =>
    and(eq(surfaces.organizationId, organizationId), eq(surfaces.sessionId, sessionId));

  return {
    async find(
      executor: Executor,
      organizationId: string,
      sessionId: string,
    ): Promise<SurfaceRow | undefined> {
      const [row] = await executor.select().from(surfaces).where(where(organizationId, sessionId));
      return row;
    },

    async findForUpdate(
      executor: Executor,
      organizationId: string,
      sessionId: string,
    ): Promise<SurfaceRow | undefined> {
      const [row] = await executor
        .select()
        .from(surfaces)
        .where(where(organizationId, sessionId))
        .for('update');
      return row;
    },

    async upsertNext(
      executor: Executor,
      organizationId: string,
      value: { sessionId: string; catalogVersion: string; document: Surface },
    ): Promise<SurfaceRow | undefined> {
      const [row] = await executor
        .insert(surfaces)
        .values({ ...value, organizationId, rev: 0, document: { ...value.document, rev: 0 } })
        .onConflictDoUpdate({
          target: surfaces.sessionId,
          set: {
            rev: sql`${surfaces.rev} + 1`,
            catalogVersion: value.catalogVersion,
            document: sql`jsonb_set(excluded.document, '{rev}', to_jsonb(${surfaces.rev} + 1))`,
            updatedAt: new Date(),
          },
          setWhere: eq(surfaces.organizationId, organizationId),
        })
        .returning();
      return row;
    },

    async replace(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      value: { rev: number; catalogVersion: string; document: Surface },
    ): Promise<void> {
      await executor
        .update(surfaces)
        .set({ ...value, updatedAt: new Date() })
        .where(where(organizationId, sessionId));
    },
  };
}
