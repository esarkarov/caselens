import { newId, type Case, type ServerEvent, type SessionSnapshot } from '@caselens/contracts';

type Listener = (message: { data?: unknown; lastEventId?: string }) => void;

/** Test double for `EventSource`, driven by hand. */
export class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readyState = 0;
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener));
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.readyState = 2;
  }

  listenerCount(): number {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }

  open(): void {
    this.readyState = 1;
    this.emit('open', {});
  }

  send(seq: number, event: ServerEvent): void {
    this.emit(event.type, { lastEventId: String(seq), data: JSON.stringify(event) });
  }

  /** The connection broke and the browser is reconnecting by itself. */
  drop(): void {
    this.readyState = 0;
    this.emit('error', {});
  }

  /** The browser gave up: a 204 or any other answer that is not a stream. */
  fail(): void {
    this.readyState = 2;
    this.emit('error', {});
  }

  private emit(type: string, message: Parameters<Listener>[0]): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(message);
  }
}

export const sessionId = newId('session');
export const caseId = newId('case');
export const runId = newId('run');

export const caseRecord: Case = {
  id: caseId,
  externalRef: 'HG-1002',
  type: 'late_delivery',
  status: 'open',
  assigneeUserId: null,
  orderRef: 'ORD-91C0D4',
  customerRef: 'CUS-0002',
  subject: 'Where is my lamp?',
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-02T08:00:00.000Z',
};

export const events = {
  started: { type: 'run.started', payload: { runId } },
  phase: {
    type: 'run.phase',
    payload: { runId, phase: 'gathering', label: 'Gathering case facts' },
  },
  text: { type: 'text.delta', payload: { runId, text: 'Looking.' } },
  finished: { type: 'run.finished', payload: { runId, status: 'awaiting_user' } },
} satisfies Record<string, ServerEvent>;

export type SnapshotRunStatus = NonNullable<SessionSnapshot['run']>['status'];

export function snapshot(
  seq: number,
  status: SnapshotRunStatus | null = null,
  patch: Partial<SessionSnapshot> = {},
): SessionSnapshot {
  return {
    seq,
    session: { id: sessionId, caseId, status: 'active', lastSeq: seq },
    surface: null,
    messages: [],
    run:
      status === null
        ? null
        : {
            id: runId,
            sessionId,
            status,
            phase: 'gathering',
            errorCode: status === 'interrupted' ? 'interrupted' : null,
            startedAt: '2026-12-02T10:00:00.000Z',
            finishedAt: null,
          },
    activity: [],
    ...patch,
  };
}
