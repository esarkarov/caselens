import {
  EVENT_PAYLOADS,
  JsonObject,
  ServerEvent,
  type LogQuery,
  type LogResponse,
  type Principal,
  type SequencedEvent,
  type ServerEventPayload,
  type ServerEventType,
} from '@caselens/contracts';
import type { Database, Executor, Transaction } from '@caselens/db';
import { z } from 'zod';

import type { SessionsService } from '../sessions';
import { publishNotice } from './feed';
import {
  insertEvent,
  selectEventsAfter,
  selectLatestRunEvents,
  selectLatestRunId,
  type StoredEvent,
} from './repository';
import { currentSurfaceOrigin, withSurfaceOrigins } from './surface-origin';

const MAX_ACTIVITY_EVENTS = 500;

const ACTIVITY_TYPES = (Object.keys(EVENT_PAYLOADS) as ServerEventType[]).filter(
  (type) => !type.startsWith('surface.'),
);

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

export function toServerEvent(row: Pick<StoredEvent, 'type' | 'payload'>): ServerEvent | null {
  const parsed = ServerEvent.safeParse({ type: row.type, payload: row.payload });
  return parsed.success ? parsed.data : null;
}

export function createEventsService(
  db: Database,
  { sessions }: { sessions: Pick<SessionsService, 'getVisibleSession' | 'reserveNextSeq'> },
) {
  const service = {
    async appendEvent(tx: Transaction, input: AppendEventInput): Promise<{ seq: number }> {
      const event = AppendEventInput.parse(input);
      const seq = await sessions.reserveNextSeq(tx, event.organizationId, event.sessionId);
      await insertEvent(tx, event.organizationId, {
        sessionId: event.sessionId,
        seq,
        runId: event.runId ?? null,
        type: event.type,
        payload: event.payload,
      });
      await publishNotice(tx, { sessionId: event.sessionId, seq });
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

    async listAfter(
      organizationId: string,
      sessionId: string,
      after: number,
      limit: number,
    ): Promise<StoredEvent[]> {
      const rows = await selectEventsAfter(db, organizationId, sessionId, after, limit);
      return withSurfaceOrigins(db, organizationId, rows);
    },

    currentSurfaceOrigin(executor: Executor, organizationId: string, sessionId: string) {
      return currentSurfaceOrigin(executor, organizationId, sessionId);
    },

    /**
     * One page of the session log, for the readers of the case (ADR 0013, decision 3). It carries
     * what the stream sends; a stored row that is no longer a valid event is left out, so its
     * number is missing.
     */
    async readLog(principal: Principal, sessionId: string, query: LogQuery): Promise<LogResponse> {
      const session = await sessions.getVisibleSession(principal, sessionId);
      const rows = await selectEventsAfter(
        db,
        principal.organizationId,
        session.id,
        query.after,
        query.limit + 1,
      );
      const page = await withSurfaceOrigins(
        db,
        principal.organizationId,
        rows.slice(0, query.limit),
      );
      return {
        entries: page.flatMap((row) => {
          const event = toServerEvent(row);
          return event ? [{ seq: row.seq, event, createdAt: row.createdAt.toISOString() }] : [];
        }),
        nextAfter: rows.length > query.limit ? (page.at(-1)?.seq ?? null) : null,
      };
    },

    latestRunId(executor: Executor, organizationId: string, sessionId: string) {
      return selectLatestRunId(executor, organizationId, sessionId);
    },

    async listRunActivity(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      runId: string,
    ): Promise<SequencedEvent[]> {
      const rows = await selectLatestRunEvents(
        executor,
        organizationId,
        sessionId,
        runId,
        ACTIVITY_TYPES,
        MAX_ACTIVITY_EVENTS,
      );
      return rows.reverse().flatMap((row) => {
        const event = toServerEvent(row);
        return event ? [{ seq: row.seq, event }] : [];
      });
    },
  };
  return service;
}

export type EventsService = ReturnType<typeof createEventsService>;
