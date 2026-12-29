import type { SessionEndReason } from '../models/session-end-reason';
import { signInAfter } from './sign-in-reason';

/**
 * A full document load, so no renderer store, React state or typed text survives. `replace`
 * takes the signed-in page out of the history entry.
 */
export function leavePage(reason: SessionEndReason): void {
  if (reason === 'user_changed') {
    globalThis.location.reload();
    return;
  }
  globalThis.location.replace(signInAfter(reason));
}
