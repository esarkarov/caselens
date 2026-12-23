import { JsonObject, newId } from '@caselens/contracts';
import type { Database, Executor } from '@caselens/db';
import { z } from 'zod';

import { hasAuditEntry, insertAuditEntry, lockDedupeKey } from './repository';

const AuditEntryInput = z.object({
  /** `null` when the system acted, such as the approval expiry sweep. */
  actorUserId: z.string().min(1).nullable(),
  type: z.string().min(1),
  subjectType: z.string().min(1),
  subjectId: z.string().min(1),
  sessionId: z.string().min(1).optional(),
  requestId: z.string().min(1),
  details: JsonObject.default({}),
});
export type AuditEntryInput = z.input<typeof AuditEntryInput>;

export function createAuditService(db: Database) {
  const service = {
    async append(
      organizationId: string,
      input: AuditEntryInput,
      executor: Executor = db,
    ): Promise<{ id: string }> {
      const entry = AuditEntryInput.parse(input);
      const id = newId('audit');
      await insertAuditEntry(executor, organizationId, {
        id,
        actorUserId: entry.actorUserId,
        type: entry.type,
        subjectType: entry.subjectType,
        subjectId: entry.subjectId,
        sessionId: entry.sessionId ?? null,
        requestId: entry.requestId,
        details: entry.details,
      });
      return { id };
    },

    /**
     * Appends a refusal once per actor, subject and `details.reason` (ADR 0013, audit of refusals).
     * The dedupe key is locked in the transaction, after any lock the caller already holds, so
     * identical refusals at once write one row (ADR 0011, lock order).
     */
    async appendOnce(
      organizationId: string,
      input: AuditEntryInput & { actorUserId: string; details: { reason: string } },
      executor: Executor = db,
    ): Promise<void> {
      const once = {
        actorUserId: input.actorUserId,
        type: input.type,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        reason: input.details.reason,
      };
      await executor.transaction(async (tx) => {
        await lockDedupeKey(tx, organizationId, once);
        if (!(await hasAuditEntry(tx, organizationId, once))) {
          await service.append(organizationId, input, tx);
        }
      });
    },
  };
  return service;
}

export type AuditService = ReturnType<typeof createAuditService>;
