export interface TitleAndDetail {
  /** What happened, in a few words, with its punctuation. */
  readonly title: string;
  readonly detail?: string;
}

/**
 * The first line of an answer and the rest. Answers start with a few words of their own, such as
 * "Done: …" or "Approved. …", before any name or text that somebody typed.
 */
export function titleAndDetail(text: string): TitleAndDetail {
  const end = text.search(/[.:]\s/);
  return end === -1
    ? { title: text }
    : { title: text.slice(0, end + 1), detail: text.slice(end + 2) };
}

/** Nobody knows whether it was done, so the first line says only that. */
export const resultNotKnown = (text: string): TitleAndDetail => ({
  title: 'Result not known.',
  detail: text,
});
