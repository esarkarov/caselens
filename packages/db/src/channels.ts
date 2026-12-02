import { sql } from 'drizzle-orm';
import pg from 'pg';

import type { Executor } from './client';

const CONNECT_TIMEOUT_MS = 5_000;

/** Delivered to listeners only if, and when, the surrounding transaction commits. */
export async function notifyChannel(
  executor: Executor,
  channel: string,
  payload: string,
): Promise<void> {
  await executor.execute(sql`select pg_notify(${channel}, ${payload})`);
}

export interface ChannelListenerOptions {
  readonly url: string;
  readonly channel: string;
  readonly applicationName: string;
  readonly minDelayMs?: number;
  readonly maxDelayMs?: number;
  onNotification(payload: string): void;
  /** Called after every successful LISTEN, including after a reconnect. */
  onListening(): void;
  onError(error: Error): void;
}

export interface ChannelListener {
  /** Settles after the first connection attempt, successful or not. */
  readonly ready: Promise<void>;
  close(): Promise<void>;
}

/** Listens on its own connection, outside any pool, and reconnects with exponential backoff. */
export function listenOnChannel(options: ChannelListenerOptions): ChannelListener {
  const { url, channel, applicationName, minDelayMs = 200, maxDelayMs = 5_000 } = options;
  const ready = Promise.withResolvers<undefined>();
  let current: pg.Client | undefined;
  let timer: NodeJS.Timeout | undefined;
  let failures = 0;
  let closed = false;

  const connect = async (): Promise<void> => {
    const client = new pg.Client({
      connectionString: url,
      application_name: applicationName,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
      keepAlive: true,
    });
    let lost = false;
    const fail = (error: Error) => {
      if (lost || closed) return;
      lost = true;
      current = undefined;
      client.end().catch(() => undefined);
      options.onError(error);
      const delay = Math.min(maxDelayMs, minDelayMs * 2 ** failures);
      failures += 1;
      timer = setTimeout(() => {
        connecting = connect();
      }, delay);
    };
    client.on('error', fail);
    client.on('end', () => {
      fail(new Error('The listener connection ended'));
    });
    client.on('notification', (message) => {
      if (message.channel === channel) options.onNotification(message.payload ?? '');
    });
    try {
      await client.connect();
      await client.query(`listen ${pg.escapeIdentifier(channel)}`);
      if (closed) {
        await client.end();
        return;
      }
      current = client;
      failures = 0;
      options.onListening();
    } catch (error) {
      if (closed) await client.end().catch(() => undefined);
      else fail(error instanceof Error ? error : new Error(String(error)));
    } finally {
      ready.resolve(undefined);
    }
  };

  let connecting = connect();

  return {
    ready: ready.promise,
    async close() {
      closed = true;
      clearTimeout(timer);
      await connecting;
      const client = current;
      current = undefined;
      await client?.end();
    },
  };
}
