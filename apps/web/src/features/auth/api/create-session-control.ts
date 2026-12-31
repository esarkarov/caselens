import type { SessionControl } from '../models/session-control';
import type { SessionEndReason } from '../models/session-end-reason';

export interface SessionControlDeps {
  readonly end: (reason: SessionEndReason) => void;
  readonly announceSignOut: () => void;
  /** A sign-out waits for its answer. */
  readonly isSigningOut: () => boolean;
}

export interface OwnedSessionControl {
  /** What the pages below get. */
  readonly control: SessionControl;
  /** A request was answered, so somebody is signed in. */
  readonly confirm: () => void;
  readonly remember: (userId: string) => void;
  readonly isSameUser: (userId: string) => boolean;
}

/** The rules for how a session ends: which reason it has and whether the other tabs are told. */
export function createSessionControl(deps: SessionControlDeps): OwnedSessionControl {
  const unsent = new Set<symbol>();
  let confirmed = false;
  let known: string | null = null;
  let told = false;

  const signedOut = () => {
    if (!told) deps.announceSignOut();
    told = true;
    deps.end('signed_out');
  };

  return {
    control: {
      signedOut,
      lost: () => {
        if (deps.isSigningOut()) signedOut();
        else deps.end(confirmed ? 'ended' : 'not_signed_in');
      },
      holdUnsent: () => {
        const held = Symbol('unsent');
        unsent.add(held);
        return () => {
          unsent.delete(held);
        };
      },
      hasUnsent: () => unsent.size > 0,
    },
    confirm: () => {
      confirmed = true;
    },
    remember: (userId) => {
      known = userId;
      confirmed = true;
    },
    isSameUser: (userId) => userId === known,
  };
}
