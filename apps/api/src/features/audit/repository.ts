import {
  and,
  auditLog,
  desc,
  eq,
  gte,
  lt,
  sessions,
  sql,
  user,
  type Executor,
  type SQL,
  type Transaction,
} from '@caselens/db';

export type AuditInsert = Omit<typeof auditLog.$inferInsert, 'organizationId' | 'createdAt'>;

export interface AuditListFilter {
  type?: string | undefined;
  actorUserId?: string | undefined;
  sessionId?: string | undefined;
  /** Inclusive. */
  from?: Date | undefined;
  /** Exclusive. */
  to?: Date | undefined;
  after?: { createdAt: Date; id: string } | undefined;
  limit: number;
}

export interface StoredAuditEntry {
  readonly row: typeof auditLog.$inferSelect;
  readonly actorName: string | null;
  readonly caseId: string | null;
}

export async function insertAuditEntry(
  executor: Executor,
  organizationId: string,
  entry: AuditInsert,
): Promise<void> {
  await executor.insert(auditLog).values({ ...entry, organizationId });
}

export type DedupeKey = Pick<AuditInsert, 'type' | 'subjectType' | 'subjectId'> & {
  actorUserId: string;
  reason: string;
};

/**
 * Holds the key until the transaction ends. The single `bigint` form never shares a key with the
 * two-`int4` order lock, so the two cannot wait on each other by a hash collision.
 */
export async function lockDedupeKey(
  tx: Transaction,
  organizationId: string,
  key: DedupeKey,
): Promise<void> {
  const name = JSON.stringify([
    'audit_once',
    organizationId,
    key.actorUserId,
    key.type,
    key.subjectType,
    key.subjectId,
    key.reason,
  ]);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`);
}

export async function hasAuditEntry(
  executor: Executor,
  organizationId: string,
  entry: DedupeKey,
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

/** Newest first. */
export function selectAuditEntries(
  executor: Executor,
  organizationId: string,
  filter: AuditListFilter,
): Promise<StoredAuditEntry[]> {
  const conditions: SQL[] = [eq(auditLog.organizationId, organizationId)];
  if (filter.sessionId) conditions.push(eq(auditLog.sessionId, filter.sessionId));
  if (filter.type) conditions.push(eq(auditLog.type, filter.type));
  if (filter.actorUserId) conditions.push(eq(auditLog.actorUserId, filter.actorUserId));
  if (filter.from) conditions.push(gte(auditLog.createdAt, filter.from));
  if (filter.to) conditions.push(lt(auditLog.createdAt, filter.to));
  if (filter.after) {
    conditions.push(
      sql`(${auditLog.createdAt}, ${auditLog.id}) < (${filter.after.createdAt}, ${filter.after.id})`,
    );
  }
  return executor
    .select({ row: auditLog, actorName: user.name, caseId: sessions.caseId })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.actorUserId))
    .leftJoin(
      sessions,
      and(
        eq(sessions.organizationId, auditLog.organizationId),
        eq(sessions.id, auditLog.sessionId),
      ),
    )
    .where(and(...conditions))
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(filter.limit);
}
