import type { ReactNode } from 'react';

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
    className="relative overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
  >
    {children}
  </div>
);
