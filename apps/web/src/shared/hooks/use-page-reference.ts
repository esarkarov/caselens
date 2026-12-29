'use client';

import { createContext, useContext, useEffect } from 'react';

import { showTitle } from '@/shared/utils/document-title';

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
