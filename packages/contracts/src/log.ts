import { z } from 'zod';

import { EventSeq, EventStreamQuery, SequencedEvent } from './sessions';

const LOG_LIMIT_MAX = 200;
const LOG_LIMIT_DEFAULT = 100;

export const LogQuery = z.strictObject({
  after: EventStreamQuery.shape.after.default(0),
  limit: z.coerce.number().int().min(1).max(LOG_LIMIT_MAX).default(LOG_LIMIT_DEFAULT),
});
export type LogQuery = z.infer<typeof LogQuery>;

export const LogEntry = z.strictObject({
  ...SequencedEvent.shape,
  createdAt: z.iso.datetime(),
});
export type LogEntry = z.infer<typeof LogEntry>;

export const LogResponse = z.strictObject({
  entries: z.array(LogEntry).max(LOG_LIMIT_MAX),
  nextAfter: EventSeq.nullable(),
});
export type LogResponse = z.infer<typeof LogResponse>;
