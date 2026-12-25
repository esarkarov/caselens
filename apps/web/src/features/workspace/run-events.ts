import {
  READ_PREVIEW_MAX_ROWS,
  type ReadToolName,
  type SequencedEvent,
  type ServerEvent,
} from '@caselens/contracts';
import type { SessionSequencer } from '@caselens/renderer';

const LOOKUP_NAMES: Readonly<Record<ReadToolName, string>> = {
  getCase: 'Case details',
  getOrder: 'Order',
  getShipmentEvents: 'Shipment events',
  getCustomerHistory: 'Customer history',
  searchPolicy: 'Policy clauses',
};

const isKnownLookup = (tool: string): tool is ReadToolName => Object.hasOwn(LOOKUP_NAMES, tool);

const isViewTool = (tool: string): boolean => tool === 'publishSurface' || tool === 'patchSurface';

export const lookupName = (tool: string): string =>
  isKnownLookup(tool) ? LOOKUP_NAMES[tool] : 'Another lookup';

export interface Lookup {
  readonly seq: number;
  readonly name: string;
  readonly result: string;
  readonly note: string | null;
}

type Finished = Extract<ServerEvent, { type: 'tool.finished' }>['payload'];

const rowsOf = ({ ok, rowCount }: Finished): string => {
  if (!ok) return 'Not read';
  if (rowCount === undefined) return 'Read';
  return `${String(rowCount)} ${rowCount === 1 ? 'row' : 'rows'}`;
};

const noteOf = ({ ok, rowCount }: Finished): string | null =>
  ok && rowCount !== undefined && rowCount > READ_PREVIEW_MAX_ROWS
    ? `The agent saw the first ${String(READ_PREVIEW_MAX_ROWS)}`
    : null;

/** Every lookup of a run in order, the failed and refused ones included. */
export function lookupsOf(entries: readonly SequencedEvent[], active: boolean): readonly Lookup[] {
  const calls: { seq: number; toolCallId: string; tool: string; finished: Finished | null }[] = [];
  let attemptStart = 0;
  for (const { seq, event } of entries) {
    if (event.type === 'run.error') {
      attemptStart = calls.length;
    } else if (event.type === 'tool.started' && !isViewTool(event.payload.tool)) {
      calls.push({ seq, ...event.payload, finished: null });
    } else if (event.type === 'tool.finished' && !isViewTool(event.payload.tool)) {
      const { toolCallId, tool } = event.payload;
      const open = calls.findLast((call) => call.toolCallId === toolCallId && !call.finished);
      if (open) open.finished = event.payload;
      else calls.push({ seq, toolCallId, tool, finished: event.payload });
    }
  }
  return calls.map(({ seq, tool, finished }, index) => ({
    seq,
    name: lookupName(tool),
    result: finished
      ? rowsOf(finished)
      : active && index >= attemptStart
        ? 'Reading now'
        : 'Not read',
    note: finished ? noteOf(finished) : null,
  }));
}

/** What the run last did to the case view, once the server had accepted it. */
export function viewChangeOf(entries: readonly SequencedEvent[]): string | null {
  const last = entries.findLast(
    ({ event }) =>
      event.type === 'tool.finished' && event.payload.ok && isViewTool(event.payload.tool),
  );
  if (last?.event.type !== 'tool.finished') return null;
  return last.event.payload.tool === 'publishSurface'
    ? 'The case view was published'
    : 'The case view was updated';
}

export interface RunEventsTracking {
  /** Wraps the sequencer so that the events follow every snapshot and event it applies. */
  readonly follow: (sequencer: SessionSequencer) => SessionSequencer;
  /** The events of the latest run, views included as far as the stream brought them. */
  readonly get: () => readonly SequencedEvent[];
  readonly subscribe: (listener: () => void) => () => void;
}

/**
 * The sequencer keeps a lookup's server text but not its row count, and no view's origin, so the
 * events themselves are kept for the panes that need them.
 */
export function trackRunEvents(): RunEventsTracking {
  let entries: readonly SequencedEvent[] = [];
  const listeners = new Set<() => void>();

  const set = (next: readonly SequencedEvent[]) => {
    entries = next;
    for (const listener of [...listeners]) listener();
  };

  return {
    follow: (sequencer) => ({
      ...sequencer,
      reset: (snapshot) => {
        sequencer.reset(snapshot);
        const runId = snapshot.run?.id;
        set(
          snapshot.activity.filter(
            ({ event }) => 'runId' in event.payload && event.payload.runId === runId,
          ),
        );
      },
      attach: (source, observer) =>
        sequencer.attach(source, {
          ...observer,
          onEvent: (event) => {
            const entry = { seq: sequencer.get().lastSeq, event };
            set(event.type === 'run.started' ? [entry] : [...entries, entry]);
            observer.onEvent?.(event);
          },
        }),
    }),

    get: () => entries,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
