import { listenOnChannel, notifyChannel, type Executor } from '@caselens/db';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';

import { describeFailure, type LogFields } from '../../platform/logging';

export const EVENT_CHANNEL = 'caselens_events';
export const EVENT_LISTENER_NAME = 'caselens-event-listener';

const EventNotice = z.strictObject({
  sessionId: z.string().min(1),
  seq: z.number().int().positive(),
});
export type EventNotice = z.infer<typeof EventNotice>;

export function publishNotice(executor: Executor, notice: EventNotice): Promise<void> {
  return notifyChannel(executor, EVENT_CHANNEL, JSON.stringify(notice));
}

function readNotice(payload: string): EventNotice | null {
  try {
    return EventNotice.parse(JSON.parse(payload));
  } catch {
    return null;
  }
}

export interface EventFeedHandlers {
  onAppend(notice: EventNotice): void;
  /** Notices may have been missed: everything that follows the log should look again. */
  onReset(): void;
}

export interface EventFeedSubscription {
  readonly ready: Promise<void>;
  /** How long no notice could arrive, in milliseconds; `0` while it listens. */
  downMs(): number;
  close(): Promise<void>;
}

export interface EventFeed {
  start(handlers: EventFeedHandlers): EventFeedSubscription;
}

export interface DatabaseEventFeedOptions {
  readonly url: string;
  readonly logger: FastifyBaseLogger;
  readonly applicationName?: string;
  readonly minDelayMs?: number;
  readonly maxDelayMs?: number;
}

export function createDatabaseEventFeed(options: DatabaseEventFeedOptions): EventFeed {
  const { applicationName = EVENT_LISTENER_NAME, logger: parent, ...connection } = options;
  const logger = parent.child({ component: 'event-feed' } satisfies LogFields);
  return {
    start(handlers) {
      let downSince: number | undefined = performance.now();
      const downMs = () =>
        downSince === undefined ? 0 : Math.round(performance.now() - downSince);
      const listener = listenOnChannel({
        ...connection,
        applicationName,
        channel: EVENT_CHANNEL,
        onNotification(payload) {
          const notice = readNotice(payload);
          if (notice) handlers.onAppend(notice);
          else logger.warn('ignored a malformed event notice');
        },
        onListening() {
          logger.info({ downMs: downMs() }, 'listening for new events');
          downSince = undefined;
          handlers.onReset();
        },
        onError(err) {
          downSince ??= performance.now();
          logger.warn(
            { ...describeFailure(err), downMs: downMs() },
            'event listener lost, reconnecting',
          );
        },
      });
      return { ready: listener.ready, downMs, close: () => listener.close() };
    },
  };
}
