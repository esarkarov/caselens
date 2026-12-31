'use client';

import { createContext, useContext } from 'react';

import type { SessionControl } from '../models/session-control';

const OUTSIDE: SessionControl = {
  signedOut: () => undefined,
  lost: () => undefined,
  holdUnsent: () => () => undefined,
  hasUnsent: () => false,
};

export const SessionContext = createContext<SessionControl>(OUTSIDE);

export const useSessionControl = (): SessionControl => useContext(SessionContext);
