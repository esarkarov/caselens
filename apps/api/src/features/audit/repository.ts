import { and, auditLog, eq, sql, type Executor } from '@caselens/db';

export type AuditInsert = Omit<typeof auditLog.$inferInsert, 'organizationId' | 'createdAt'>;

export async function insertAuditEntry(
  executor: Executor,
  organizationId: string,
  entry: AuditInsert,
): Promise<void> {
  await executor.insert(auditLog).values({ ...entry, organizationId });
}

export async function hasAuditEntry(
  executor: Executor,
  organizationId: string,
  entry: Pick<AuditInsert, 'type' | 'subjectType' | 'subjectId'> & {
    actorUserId: string;
    reason: string;
  },
): Promise<boolean> {
  const [row] = await executor
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.organizationId, organizationId),
        eq(auditLog.actorUserId, entry.actorUserId),
        eq(auditLog.type, entry.type),
        eq(auditLog.subjectType, entry.subjectType),
        eq(auditLog.subjectId, entry.subjectId),
        sql`${auditLog.details} ->> 'reason' = ${entry.reason}`,
      ),
    )
    .limit(1);
  return row !== undefined;
}
