'use client';

import { useEffect, useState, type RefObject } from 'react';

/** The widths of the `one-pane`, `two-panes` and `three-panes` variants in `globals.css`. */
export type PaneLayout = 'one' | 'two' | 'three';

const TWO_PANES_FROM = 780;
const THREE_PANES_FROM = 1200;

const layoutOf = (width: number): PaneLayout =>
  width >= THREE_PANES_FROM ? 'three' : width >= TWO_PANES_FROM ? 'two' : 'one';

/**
 * How many panes the width of `container` itself leaves room for. CSS has already drawn them; this
 * only tells which roles fit, so it is `null` until the browser has measured.
 */
export function usePaneLayout(container: RefObject<HTMLElement | null>): PaneLayout | null {
  const [layout, setLayout] = useState<PaneLayout | null>(null);

  useEffect(() => {
    const element = container.current;
    if (element === null) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setLayout(layoutOf(entry.contentRect.width));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [container]);

  return layout;
}
