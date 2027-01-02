import type { ReactNode } from 'react';

/** The heading of one part of a side pane, with a line above it. */
export const PartHeading = ({ id, children }: Readonly<{ id?: string; children: ReactNode }>) => (
  <h3 id={id} className="mt-5 mb-1.5 border-t border-line pt-3 text-label font-semibold text-ink2">
    {children}
  </h3>
);
