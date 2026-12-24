import { z } from 'zod';

import { ServerEvent, SurfaceOrigin } from './events';
import { CaseId, MessageId, RunId, SessionId } from './ids';
import { MessageRole, RunErrorCode, RunPhase, RunStatus } from './runs';
import { Surface } from './surface';

const MAX_EVENT_SEQ = 2_147_483_647;

export const EventSeq = z.number().int().min(0).max(MAX_EVENT_SEQ);
export type EventSeq = z.infer<typeof EventSeq>;

export const EventStreamQuery = z.object({
  after: z
    .string()
    .regex(/^(0|[1-9][0-9]{0,9})$/, 'Expected a non-negative integer')
    .transform(Number)
    .pipe(EventSeq)
    .optional(),
});
export type EventStreamQuery = z.infer<typeof EventStreamQuery>;

export const Session = z.object({
  id: SessionId,
  caseId: CaseId,
  status: z.enum(['active', 'closed']),
  lastSeq: EventSeq,
});
export type Session = z.infer<typeof Session>;

export const SessionParams = z.object({ id: SessionId });
export type SessionParams = z.infer<typeof SessionParams>;

export const CaseSessionResponse = z.object({ session: Session });
export type CaseSessionResponse = z.infer<typeof CaseSessionResponse>;

export const Run = z.object({
  id: RunId,
  sessionId: SessionId,
  status: RunStatus,
  phase: RunPhase.nullable(),
  errorCode: RunErrorCode.nullable(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});
export type Run = z.infer<typeof Run>;

export const RunParams = z.object({ id: RunId });
export type RunParams = z.infer<typeof RunParams>;

export const RunResponse = z.object({ run: Run });
export type RunResponse = z.infer<typeof RunResponse>;

export const Message = z.object({
  id: MessageId,
  runId: RunId.nullable(),
  role: MessageRole,
  content: z.string(),
  createdAt: z.iso.datetime(),
});
export type Message = z.infer<typeof Message>;

export const StartRunRequest = z.strictObject({
  content: z.string().trim().min(1).max(4000),
  clientMsgId: z.uuid(),
});
export type StartRunRequest = z.infer<typeof StartRunRequest>;

export const StartRunResponse = z.object({
  run: Run,
  messageId: MessageId,
  duplicate: z.boolean(),
});
export type StartRunResponse = z.infer<typeof StartRunResponse>;

export const SequencedEvent = z.object({
  seq: EventSeq,
  event: ServerEvent,
});
export type SequencedEvent = z.infer<typeof SequencedEvent>;

export const SessionSnapshot = z.object({
  seq: EventSeq,
  session: Session,
  surface: Surface.nullable(),
  /** `null`: there is no view. Absent: an API built before the origin existed. */
  surfaceOrigin: SurfaceOrigin.nullable().optional(),
  messages: z.array(Message),
  run: Run.nullable(),
  activity: z.array(SequencedEvent),
});
export type SessionSnapshot = z.infer<typeof SessionSnapshot>;
