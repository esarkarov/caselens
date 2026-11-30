import type { JsonObject } from '@caselens/contracts';
import { events, type Executor } from '@caselens/db';

export interface EventInsert {
  sessionId: string;
  seq: number;
  runId: string | null;
  type: string;
  payload: JsonObject;
}

export async function insertEvent(
  executor: Executor,
  organizationId: string,
  event: EventInsert,
): Promise<void> {
  await executor.insert(events).values({ organizationId, ...event });
}
