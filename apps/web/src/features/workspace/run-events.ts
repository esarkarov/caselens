import type { ReadToolName, SequencedEvent, ServerEvent } from '@caselens/contracts';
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
  readonly notes: readonly LookupNote[];
}

export interface LookupNote {
  readonly text: string;
  /** Words of the customer that the agent did not read: a person must look. */
  readonly mustLook: boolean;
}

type Finished = Extract<ServerEvent, { type: 'tool.finished' }>['payload'];

const rowsOf = ({ ok, rowCount }: Finished): string => {
  if (!ok) return 'Not read';
  if (rowCount === undefined) return 'Read';
  return `${String(rowCount)} ${rowCount === 1 ? 'row' : 'rows'}`;
};

/** Runs from before the events said it: the agent always saw at most the first 5 rows. */
const EARLIER_PREVIEW_ROWS = 5;

/** Their rows go from old to new, and the agent gets the newest. */
const TIME_ORDERED: ReadonlySet<string> = new Set<ReadToolName>([
  'getShipmentEvents',
  'getCustomerHistory',
]);

const rowsSeen = ({ tool, rowCount, previewRows }: Finished): string | null => {
  if (rowCount === undefined) return null;
  if (previewRows === undefined) {
    return rowCount > EARLIER_PREVIEW_ROWS
      ? `The agent saw the first ${String(EARLIER_PREVIEW_ROWS)}`
      : null;
  }
  if (previewRows >= rowCount) return null;
  if (previewRows === 0) return `The agent saw none of ${rowCount === 1 ? 'it' : 'them'}`;
  return TIME_ORDERED.has(tool)
    ? `The agent saw the newest ${String(previewRows)}`
    : `The agent saw ${String(previewRows)} of the ${String(rowCount)} rows`;
};

/** What the customer can have written, which is named when it was cut. */
const customerTextCut = (message: boolean, subject: boolean): string | null => {
  if (message && subject) {
    return "The customer's message and the case subject were cut. The agent did not read all of them";
  }
  if (message) return "The customer's message was cut. The agent did not read all of it";
  return subject ? 'The case subject was cut. The agent did not read all of it' : null;
};

const plain = (text: string): LookupNote => ({ text, mustLook: false });

const textCut = ({ tool, cutColumns = [] }: Finished): readonly LookupNote[] => {
  if (cutColumns.length === 0) return [];
  const message = tool === 'getCase' && cutColumns.includes('customerMessage');
  const subject = tool === 'getCase' && cutColumns.includes('subject');
  const named = customerTextCut(message, subject);
  if (named === null) return [plain('Long text was cut')];
  const others = cutColumns.length - Number(message) - Number(subject);
  const customer = { text: named, mustLook: true };
  return others === 0 ? [customer] : [customer, plain('Other long text was cut too')];
};

const notesOf = (finished: Finished): readonly LookupNote[] => {
  if (!finished.ok) return [];
  const rows = rowsSeen(finished);
  return [...(rows === null ? [] : [plain(rows)]), ...textCut(finished)];
};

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
    notes: finished ? notesOf(finished) : [],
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
