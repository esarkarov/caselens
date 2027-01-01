import type { ServerResponse } from 'node:http';

import type { ServerEvent } from '@caselens/contracts';
import type { FastifyBaseLogger } from 'fastify';

import { describeFailure } from '../../platform/logging';
import type { StoredEvent } from './repository';
import { toServerEvent } from './service';

export interface StreamState {
  readonly status: 'active' | 'closed';
  readonly lastSeq: number;
  readonly activeRunId: string | null;
}

export type CloseReason =
  | 'settled'
  | 'session_closed'
  | 'client_disconnect'
  | 'shutdown'
  | 'access_revoked'
  | 'slow_client'
  | 'invalid_event'
  | 'unrecoverable'
  | 'error';

export interface StreamSettings {
  readonly keepaliveMs: number;
  readonly drainTimeoutMs: number;
  readonly batchSize: number;
}

export interface EventStreamInput {
  readonly response: ServerResponse;
  readonly log: FastifyBaseLogger;
  readonly sessionId: string;
  readonly runId: string | null;
  readonly after: number;
  readonly resumeSource: 'last-event-id' | 'after' | 'none';
  readonly settings: StreamSettings;
  readEvents(after: number, limit: number): Promise<StoredEvent[]>;
  readState(): Promise<StreamState | undefined>;
  /** Resolves `false` once the viewer may no longer see the session. */
  readonly stillAllowed: () => Promise<boolean>;
  readonly isShuttingDown: () => boolean;
  /** The stream stopped: nothing more will be sent. */
  readonly onClosed: () => void;
  /** The response is gone from the socket. */
  readonly onEnded: () => void;
}

export interface EventStream {
  readonly sessionId: string;
  /** Something may have been appended: read the log again. */
  wake(): void;
  /** Sends whatever the log still holds, then ends the response. */
  finish(timeoutMs: number): Promise<void>;
}

export const frame = (seq: number, event: ServerEvent): string =>
  `id: ${String(seq)}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

const KEEPALIVE = ': keepalive\n\n';

function within(work: Promise<unknown>, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);
  });
  return Promise.race([work.then(() => true), timeout]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * One viewer of one session. The log is the only buffer: a wake-up just marks the stream dirty,
 * and a single loop reads `seq > cursor`. Commit order equals `seq` order within a session, so the
 * cursor can neither skip nor repeat an event.
 */
export function openEventStream(input: EventStreamInput): EventStream {
  const { response, log, sessionId, settings } = input;
  const ended = Promise.withResolvers<undefined>();
  const openedAt = performance.now();
  let cursor = input.after;
  let runId = input.runId;
  let dirty = false;
  let closed = false;
  let checking = false;
  let delivering: Promise<void> | undefined;
  let abandonDrain: (() => void) | undefined;
  let linger: NodeJS.Timeout | undefined;
  const isClosed = () => closed;

  const close = (reason: CloseReason) => {
    if (closed) return;
    closed = true;
    clearInterval(keepalive);
    abandonDrain?.();
    input.onClosed();
    if (reason === 'slow_client') response.destroy();
    else if (!response.destroyed) {
      response.end();
      // A viewer that stopped reading must not keep the socket, and with it `app.close`, open.
      linger = setTimeout(() => {
        response.destroy();
      }, settings.drainTimeoutMs);
    }
    log.info(
      {
        sessionId,
        runId,
        resumeAfter: input.after,
        lastSeq: cursor,
        reason: reason === 'settled' && input.isShuttingDown() ? 'shutdown' : reason,
        durationMs: Math.round(performance.now() - openedAt),
      },
      'event stream closed',
    );
  };

  const drained = (): Promise<boolean> =>
    new Promise((resolve) => {
      const settle = (ok: boolean) => {
        clearTimeout(timer);
        response.off('drain', onDrain);
        abandonDrain = undefined;
        resolve(ok);
      };
      const onDrain = () => {
        settle(true);
      };
      const timer = setTimeout(() => {
        close('slow_client');
      }, settings.drainTimeoutMs);
      abandonDrain = () => {
        settle(false);
      };
      response.once('drain', onDrain);
    });

  const catchUp = async (): Promise<void> => {
    let knownLastSeq = 0;
    while (!closed) {
      const rows = await input.readEvents(cursor, settings.batchSize);
      if (rows.length === 0 && cursor < knownLastSeq) {
        close('unrecoverable');
        return;
      }
      for (const row of rows) {
        if (isClosed()) return;
        const event = toServerEvent(row);
        if (!event) {
          log.error(
            { sessionId, seq: row.seq, type: row.type },
            'stored event does not match its contract',
          );
          close('invalid_event');
          return;
        }
        const accepted = response.write(frame(row.seq, event));
        cursor = row.seq;
        runId = row.runId ?? runId;
        if (!accepted && !(await drained())) return;
      }
      if (rows.length === settings.batchSize) continue;
      const state = await input.readState();
      if (state === undefined || state.status === 'closed') {
        close('session_closed');
        return;
      }
      knownLastSeq = state.lastSeq;
      if (cursor < state.lastSeq) continue;
      if (state.activeRunId === null) close('settled');
      return;
    }
  };

  const deliver = (): Promise<void> => {
    delivering ??= (async () => {
      try {
        while (dirty && !closed) {
          dirty = false;
          await catchUp();
        }
      } catch (err) {
        log.error({ ...describeFailure(err), sessionId }, 'event stream failed');
        close('error');
      } finally {
        delivering = undefined;
      }
    })();
    return delivering;
  };

  const wake = () => {
    if (closed) return;
    dirty = true;
    void deliver();
  };

  const tick = async () => {
    if (closed || checking) return;
    checking = true;
    try {
      if (!(await input.stillAllowed())) {
        close('access_revoked');
        return;
      }
      if (!isClosed() && !response.writableNeedDrain) response.write(KEEPALIVE);
      wake();
    } catch (err) {
      log.error(
        { ...describeFailure(err), sessionId },
        'event stream access could not be verified',
      );
      close('error');
    } finally {
      checking = false;
    }
  };

  const keepalive = setInterval(() => {
    void tick();
  }, settings.keepaliveMs);

  response.once('close', () => {
    close('client_disconnect');
    clearTimeout(linger);
    input.onEnded();
    ended.resolve(undefined);
  });

  log.info(
    { sessionId, runId, resumeAfter: input.after, resumeSource: input.resumeSource },
    'event stream opened',
  );

  return {
    sessionId,
    wake,
    async finish(timeoutMs) {
      const flushed = (async () => {
        wake();
        await delivering;
        close('shutdown');
        await ended.promise;
      })();
      if (await within(flushed, timeoutMs)) return;
      close('shutdown');
      response.destroy();
      await within(ended.promise, timeoutMs);
    },
  };
}
