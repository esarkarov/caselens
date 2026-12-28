import type { SequencedEvent, ServerEvent, SurfaceOrigin } from '@caselens/contracts';

export type Author = 'agent' | 'caselens' | 'unknown';

/** "Reply" claims no author. */
export const AUTHOR_LABELS: Readonly<Record<Author, string>> = {
  agent: 'Agent',
  caselens: 'CaseLens',
  unknown: 'Reply',
};

/** What only a run that called the model can have written to its log. */
const provesModelCall = (event: ServerEvent): boolean =>
  event.type === 'tool.started' ||
  event.type === 'tool.finished' ||
  (event.type === 'run.phase' &&
    (event.payload.phase === 'analyzing' || event.payload.phase === 'composing')) ||
  (event.type === 'surface.snapshot' && event.payload.origin === 'agent');

function authorOf(attempt: readonly ServerEvent[], viewOrigin: SurfaceOrigin | null): Author {
  if (attempt.some(provesModelCall)) return 'agent';
  const madeWithoutModel = attempt.some(
    (event) =>
      (event.type === 'surface.snapshot' && event.payload.origin === 'template_model_off') ||
      (event.type === 'run.finished' && viewOrigin === 'template_model_off'),
  );
  return madeWithoutModel ? 'caselens' : 'unknown';
}

/**
 * Who wrote the sentences of each event's run, by the event's `seq`: decided from what the server
 * recorded around a sentence, never from its words. A retried run is judged per attempt, because
 * the model may have been switched off in between.
 *
 * `viewOrigin` is the origin of the view on screen, for a snapshot's activity, which leaves the
 * views out. It speaks for the last run only, and only once that run has finished.
 */
export function authorsBySeq(
  entries: readonly SequencedEvent[],
  viewOrigin: SurfaceOrigin | null = null,
): ReadonlyMap<number, Author> {
  const attempts: SequencedEvent[][] = [];
  let runId: string | null = null;
  let ended = true;
  for (const entry of entries) {
    const { event } = entry;
    if (event.type === 'action.result' || event.type === 'approval.updated') continue;
    const latest = attempts.at(-1);
    // The server patches a card after a run too, which starts no attempt and changes no author.
    if (event.type === 'surface.patch' && latest !== undefined) {
      latest.push(entry);
      continue;
    }
    const ofRun: string | null = 'runId' in event.payload ? event.payload.runId : runId;
    if (event.type === 'run.started' || ofRun !== runId || ended) attempts.push([]);
    runId = ofRun;
    ended = event.type === 'run.error';
    attempts.at(-1)?.push(entry);
  }
  return new Map(
    attempts.flatMap((attempt, index) => {
      const author = authorOf(
        attempt.map(({ event }) => event),
        index === attempts.length - 1 ? viewOrigin : null,
      );
      return attempt.map(({ seq }) => [seq, author] as const);
    }),
  );
}
