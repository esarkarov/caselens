import { isFinalAnswer } from './final-answer';
import { isUnauthenticated } from './unauthenticated';

/**
 * Whether what was read before may stay on the page after this error of a later read. Not after a
 * refusal: the server no longer shows it to this person.
 */
export const keepsContent = (error: unknown): boolean =>
  !isFinalAnswer(error) && !isUnauthenticated(error);
