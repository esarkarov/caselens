import type { ReactNode } from 'react';

import { FOCUS_RING } from '@/shared/ui/focus-ring';

/**
 * A wide table scrolls sideways here, not the page; the tab stop lets a keyboard scroll it.
 * `relative` keeps visually hidden labels in the table from widening the page.
 */
export const ScrollRegion = ({
  label,
  children,
}: Readonly<{ label: string; children: ReactNode }>) => (
  <div
    role="region"
    aria-label={label}
    tabIndex={0}
    className={`relative overflow-x-auto ${FOCUS_RING}`}
  >
    {children}
  </div>
);
