'use client';

import { createContext, useContext, useEffect, type RefObject } from 'react';

import { showTitle } from '@/shared/utils/document-title';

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

export const PageReferenceContext = createContext<(reference: string | null) => void>(
  () => undefined,
);

/**
 * Names a loaded page by its reference, such as "HG-1001": in the phone's top bar, and in the
 * title, as `title`. Never pass a customer's text; a title stays in the browser's history.
 */
export function usePageReference(reference: string | null, title: string | null): void {
  const setReference = useContext(PageReferenceContext);
  useEffect(() => {
    if (reference === null) return undefined;
    setReference(reference);
    return () => {
      setReference(null);
    };
  }, [reference, setReference]);
  useEffect(() => (title === null ? undefined : showTitle(title)), [title]);
}
