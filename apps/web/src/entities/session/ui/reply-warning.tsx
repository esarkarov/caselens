'use client';

import { createContext, useContext } from 'react';

/** The passages whose decision a reply of the view may not know. The replay provides none. */
export const DoubtedRepliesContext = createContext<ReadonlySet<string>>(new Set());

export function ReplyWarning({ elementId }: Readonly<{ elementId: string }>) {
  const doubted = useContext(DoubtedRepliesContext);
  if (!doubted.has(elementId)) return null;
  return (
    <p className="text-body wrap-break-word">
      <mark className="-mx-1 bg-mark box-decoration-clone px-1 py-0.5 text-markink">
        Check the reply in this view before you send it. It was written before this decision and may
        still promise this action.
      </mark>
    </p>
  );
}
