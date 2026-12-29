import type { LogEntry, Message } from '@caselens/contracts';

import type { TimelineStep } from '../models/timeline-step';
import { ERROR_WORDS } from './audit-words';

export interface RunGroup {
  /** The id of the run, or null for what happened before the first one. */
  readonly runId: string | null;
  /** "Run 2", counted from the first event of the log, or "Before the first run". */
  readonly name: string;
  readonly steps: readonly TimelineStep[];
  /** What the person asked, as stored; null when no message of this run was read. */
  readonly question: string | null;
  /** How the run last ended; null when the loaded log has no end of it. */
  readonly result: string | null;
}

const RESULT_WORDS = {
  awaiting_user: 'Ready for a person to review',
  completed: 'Completed',
} as const;

function resultOf(entries: readonly LogEntry[]): string | null {
  let result: string | null = null;
  for (const { event } of entries) {
    if (event.type === 'run.finished') result = RESULT_WORDS[event.payload.status];
    else if (event.type === 'run.cancelled') result = 'Cancelled';
    else if (event.type === 'run.error') {
      result = `Not finished: ${ERROR_WORDS[event.payload.code]}`;
    } else if (event.type === 'run.phase') {
      // A run that was retried goes on, so its earlier end is not its result.
      result = null;
    }
  }
  return result;
}

/** The steps under the run they followed: what happens after a run belongs to it until the next. */
export function groupByRun(
  steps: readonly TimelineStep[],
  entries: readonly LogEntry[],
  messages: readonly Message[],
): readonly RunGroup[] {
  const starts = new Map<string, string>(
    entries.flatMap(({ seq, event }) =>
      event.type === 'run.started' ? [[`event-${String(seq)}`, event.payload.runId] as const] : [],
    ),
  );
  const groups: { runId: string | null; steps: TimelineStep[] }[] = [];
  for (const step of steps) {
    const started = starts.get(step.id);
    const open = groups.at(-1);
    if (started !== undefined) groups.push({ runId: started, steps: [step] });
    else if (open === undefined) groups.push({ runId: null, steps: [step] });
    else open.steps.push(step);
  }

  let count = 0;
  return groups.map(({ runId, steps: own }, index) => {
    if (runId === null) {
      return { runId, name: 'Before the first run', steps: own, question: null, result: null };
    }
    count += 1;
    const from = own[0]?.seq ?? 0;
    const until = groups[index + 1]?.steps[0]?.seq ?? Infinity;
    return {
      runId,
      name: `Run ${String(count)}`,
      steps: own,
      question:
        messages.find((message) => message.runId === runId && message.role === 'user')?.content ??
        null,
      result: resultOf(entries.filter(({ seq }) => seq >= from && seq < until)),
    };
  });
}
