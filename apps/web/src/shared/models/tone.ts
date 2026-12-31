/** `warning` is for what nobody knows or what may be out of date; it never says "failed". */
export type Tone = 'success' | 'progress' | 'warning' | 'problem';

/** `sending` is a quiet line, not a message: the answer takes its place. */
export type NoticeTone = Tone | 'sending';
