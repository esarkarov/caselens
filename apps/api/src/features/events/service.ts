import {
  EVENT_PAYLOADS,
  JsonObject,
  type ServerEventPayload,
  type ServerEventType,
} from '@caselens/contracts';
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

export interface AppendServerEventInput<T extends ServerEventType> {
  organizationId: string;
  sessionId: string;
  runId?: string;
  type: T;
  payload: ServerEventPayload<T>;
}

export function createEventsService({
  sessions,
}: {
  sessions: Pick<SessionsService, 'reserveNextSeq'>;
}) {
  const service = {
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

    appendServerEvent<T extends ServerEventType>(
      tx: Transaction,
      input: AppendServerEventInput<T>,
    ): Promise<{ seq: number }> {
      const payload = EVENT_PAYLOADS[input.type].parse(input.payload) as JsonObject;
      return service.appendEvent(tx, {
        organizationId: input.organizationId,
        sessionId: input.sessionId,
        ...(input.runId === undefined ? {} : { runId: input.runId }),
        type: input.type,
        payload,
      });
    },
  };
  return service;
}

export type EventsService = ReturnType<typeof createEventsService>;
