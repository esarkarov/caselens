import { JsonObject } from '@caselens/contracts';
import type { Transaction } from '@caselens/db';
import { z } from 'zod';

import { parseInput } from '../../platform/http';
import type { SessionsService } from '../sessions';
import { insertEvent } from './repository';

const AppendEventInput = z.object({
  organizationId: z.string().min(1),
  sessionId: z.string().min(1),
  runId: z.string().min(1).optional(),
  type: z.string().trim().min(1),
  payload: JsonObject,
});
export type AppendEventInput = z.input<typeof AppendEventInput>;

export function createEventsService({
  sessions,
}: {
  sessions: Pick<SessionsService, 'reserveNextSeq'>;
}) {
  return {
    async appendEvent(tx: Transaction, input: AppendEventInput): Promise<{ seq: number }> {
      const event = parseInput(AppendEventInput, input, 'body');
      const seq = await sessions.reserveNextSeq(tx, event.organizationId, event.sessionId);
      await insertEvent(tx, event.organizationId, {
        sessionId: event.sessionId,
        seq,
        runId: event.runId ?? null,
        type: event.type,
        payload: event.payload,
      });
      return { seq };
    },
  };
}

export type EventsService = ReturnType<typeof createEventsService>;
