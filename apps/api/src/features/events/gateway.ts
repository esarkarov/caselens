import type { Principal } from '@caselens/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { RateLimitedError, notFound, serviceUnavailable } from '../../platform/errors';
import type { StoredEvent } from './repository';
import { openEventStream, type EventStream, type StreamSettings, type StreamState } from './stream';

export interface EventStreamOptions extends StreamSettings {
  readonly maxStreamsPerUser: number;
  readonly retryMs: number;
}

export const DEFAULT_EVENT_STREAM_OPTIONS: EventStreamOptions = {
  keepaliveMs: 15_000,
  drainTimeoutMs: 30_000,
  batchSize: 20,
  maxStreamsPerUser: 4,
  retryMs: 1_000,
};

export interface EventStreamSource {
  listAfter(
    organizationId: string,
    sessionId: string,
    after: number,
    limit: number,
  ): Promise<StoredEvent[]>;
  readState(organizationId: string, sessionId: string): Promise<StreamState | undefined>;
}

export interface ResumePoint {
  readonly after: number;
  readonly source: 'last-event-id' | 'after' | 'none';
}

export interface OpenRequest {
  readonly request: FastifyRequest;
  readonly reply: FastifyReply;
  readonly principal: Principal;
  readonly sessionId: string;
  readonly resume: ResumePoint;
  readonly stillAllowed: () => Promise<boolean>;
}

const HEADERS = {
  'content-type': 'text/event-stream',
  'cache-control': 'no-cache, no-transform',
  'x-accel-buffering': 'no',
  connection: 'keep-alive',
};

const shuttingDown = () => serviceUnavailable('The server is shutting down');

/** In-process fan-out: it assumes a single API process (ADR 0011). */
export function createEventStreamGateway(
  source: EventStreamSource,
  overrides: Partial<EventStreamOptions> = {},
) {
  const options = { ...DEFAULT_EVENT_STREAM_OPTIONS, ...overrides };
  const streams = new Set<EventStream>();
  const slots = new Map<string, number>();
  let closing = false;

  const reserve = (principal: Principal, request: FastifyRequest): (() => void) => {
    const key = JSON.stringify([principal.organizationId, principal.userId]);
    const used = slots.get(key) ?? 0;
    if (used >= options.maxStreamsPerUser) {
      request.log.info(
        { userId: principal.userId, open: used },
        'stream refused: the user has the most streams open',
      );
      // A slot frees when a stream ends, which a dead connection does at its next keepalive.
      throw new RateLimitedError(
        'Too many open event streams',
        Math.max(1, Math.ceil(options.keepaliveMs / 1000)),
      );
    }
    slots.set(key, used + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = (slots.get(key) ?? 1) - 1;
      if (remaining === 0) slots.delete(key);
      else slots.set(key, remaining);
    };
  };

  /** Returns whether a stream now owns the slot. */
  const attach = async (input: OpenRequest, release: () => void): Promise<boolean> => {
    const { request, reply, principal, sessionId, resume } = input;
    const { organizationId } = principal;
    const state = await source.readState(organizationId, sessionId);
    if (!state) throw notFound('Session');
    const nothingToResume =
      state.status === 'closed' ||
      resume.after > state.lastSeq ||
      (resume.after === state.lastSeq && state.activeRunId === null);
    if (nothingToResume) {
      void reply.status(204).send();
      return false;
    }
    if (isClosing()) throw shuttingDown();

    void reply.hijack();
    if (request.raw.socket.destroyed) return false;
    const response = reply.raw;
    for (const [name, value] of Object.entries(reply.getHeaders())) {
      if (value !== undefined) response.setHeader(name, value);
    }
    response.writeHead(200, HEADERS);
    response.write(`retry: ${String(options.retryMs)}

`);
    const stream: EventStream = openEventStream({
      response,
      log: request.log,
      sessionId,
      runId: state.activeRunId,
      after: resume.after,
      resumeSource: resume.source,
      settings: options,
      readEvents: (after, limit) => source.listAfter(organizationId, sessionId, after, limit),
      readState: () => source.readState(organizationId, sessionId),
      stillAllowed: input.stillAllowed,
      isShuttingDown: isClosing,
      onClosed: release,
      onEnded: () => {
        streams.delete(stream);
      },
    });
    streams.add(stream);
    stream.wake();
    return true;
  };

  return {
    /**
     * The caller has already authorized the session. Answers `204`, which stops an `EventSource`
     * from reconnecting, when there is nothing left to resume; otherwise takes over the response.
     */
    async open(input: OpenRequest): Promise<void> {
      if (closing) throw shuttingDown();
      const release = reserve(input.principal, input.request);
      let handedOver = false;
      try {
        handedOver = await attach(input, release);
      } finally {
        if (!handedOver) release();
      }
    },

    notify(sessionId: string): void {
      for (const stream of streams) if (stream.sessionId === sessionId) stream.wake();
    },

    wakeAll(): void {
      for (const stream of streams) stream.wake();
    },

    /** Refuses new streams. Open ones keep delivering until `close`. */
    beginShutdown(): void {
      closing = true;
    },

    async close(timeoutMs: number): Promise<void> {
      closing = true;
      await Promise.all([...streams].map((stream) => stream.finish(timeoutMs)));
    },

    stats: () => ({ streams: streams.size, users: slots.size }),
  };

  function isClosing(): boolean {
    return closing;
  }
}

export type EventStreamGateway = ReturnType<typeof createEventStreamGateway>;
