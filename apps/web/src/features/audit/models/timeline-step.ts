export type Actor =
  /** `name` is null when the record does not say which person it was. */
  | { readonly kind: 'user'; readonly name: string | null }
  | { readonly kind: 'agent' }
  /** CaseLens itself, in a run that the log proves was made without the model. */
  | { readonly kind: 'caselens' }
  /** The log does not prove who wrote a note. */
  | { readonly kind: 'unknown' }
  | { readonly kind: 'system' };

export interface TimelineStep {
  readonly id: string;
  readonly at: string;
  /** The last event of the log that has happened at this step. */
  readonly seq: number;
  readonly actor: Actor;
  /** Built from codes, server-written summaries and names; never from text the model wrote. */
  readonly what: string;
  /** The words of a note, to be shown as a quotation of its actor. */
  readonly quote: string | null;
  /** An answer of the server to a request or an approval. */
  readonly decision: boolean;
  /** A person requested, approved or rejected something. What the server answered is not one. */
  readonly byPerson: boolean;
}
