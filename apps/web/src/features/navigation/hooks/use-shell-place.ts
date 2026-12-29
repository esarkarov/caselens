'use client';

import { createContext, useContext, type RefObject } from 'react';

/** Where a part of the sidebar is drawn: the sidebar itself, as a rail or not, or the drawer. */
export interface ShellPlace {
  readonly rail: boolean;
  readonly inDrawer: boolean;
  readonly closeDrawer: () => void;
  /** The phone's "Open navigation" button, where focus can go once the drawer is gone. */
  readonly drawerButton: RefObject<HTMLButtonElement | null>;
}

const OUTSIDE: ShellPlace = {
  rail: false,
  inDrawer: false,
  closeDrawer: () => undefined,
  drawerButton: { current: null },
};

export const ShellPlaceContext = createContext<ShellPlace>(OUTSIDE);

export const useShellPlace = (): ShellPlace => useContext(ShellPlaceContext);
