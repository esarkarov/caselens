import { auditLog, type Executor } from '@caselens/db';

export type AuditInsert = Omit<typeof auditLog.$inferInsert, 'organizationId' | 'createdAt'>;

export async function insertAuditEntry(
  executor: Executor,
  organizationId: string,
  entry: AuditInsert,
): Promise<void> {
  await executor.insert(auditLog).values({ ...entry, organizationId });
}
