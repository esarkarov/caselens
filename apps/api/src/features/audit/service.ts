import { JsonObject, newId } from '@caselens/contracts';
import type { Database, Executor } from '@caselens/db';
import { z } from 'zod';

import { parseInput } from '../../platform/http';
import { insertAuditEntry } from './repository';

const AuditEntryInput = z.object({
  actorUserId: z.string().min(1),
  type: z.string().min(1),
  subjectType: z.string().min(1),
  subjectId: z.string().min(1),
  sessionId: z.string().min(1).optional(),
  requestId: z.string().min(1),
  details: JsonObject.default({}),
});
export type AuditEntryInput = z.input<typeof AuditEntryInput>;

export function createAuditService(db: Database) {
  return {
    async append(
      organizationId: string,
      input: AuditEntryInput,
      executor: Executor = db,
    ): Promise<{ id: string }> {
      const entry = parseInput(AuditEntryInput, input, 'body');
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
  };
}

export type AuditService = ReturnType<typeof createAuditService>;
