import type { UnsentChanges } from '../models/unsent-changes';

const WORDS = [
  ['reply', 'the reply', 'the replies'],
  ['note', 'the note', 'the notes'],
  ['form', 'the form', 'the forms'],
] as const;

const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

/** What a new run may replace, such as "the reply, the note and the form". */
export function describeUnsentChanges(changes: UnsentChanges): string {
  const named = WORDS.flatMap(([kind, one, several]) =>
    changes[kind] === 0 ? [] : [changes[kind] === 1 ? one : several],
  );
  return `Your changes to ${LIST.format(named)} may be replaced.`;
}
