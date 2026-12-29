'use client';

import { createContext, useContext } from 'react';

export interface SessionControl {
  /** The server confirmed the sign-out: tell the other tabs, once, and clear this one. */
  readonly signedOut: () => void;
  /**
   * A request answered `401`. While a sign-out waits for its answer this confirms it: the page
   * leaves before a late answer could still tell the other tabs. Otherwise the session ended, or
   * nobody was signed in on this page at all.
   */
  readonly lost: () => void;
  /** Marks text the person has not sent until the returned function is called. */
  readonly holdUnsent: () => () => void;
  readonly hasUnsent: () => boolean;
}

const OUTSIDE: SessionControl = {
  signedOut: () => undefined,
  lost: () => undefined,
  holdUnsent: () => () => undefined,
  hasUnsent: () => false,
};

export const SessionContext = createContext<SessionControl>(OUTSIDE);

export const useSessionControl = (): SessionControl => useContext(SessionContext);
