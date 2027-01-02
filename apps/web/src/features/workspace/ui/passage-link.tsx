'use client';

import type { ReactNode } from 'react';

import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { passageAnchor } from '../utils/passages';

export interface PassageLinkProps {
  readonly elementId: string;
  readonly onShow: (elementId: string) => void;
  readonly children: ReactNode;
}

/** Leads to a passage a person must look at before a decision, so it uses the marker. */
export function PassageLink({ elementId, onShow, children }: PassageLinkProps) {
  return (
    <a
      href={`#${passageAnchor(elementId)}`}
      className={`bg-mark box-decoration-clone px-1 py-0.5 font-semibold text-markink underline underline-offset-2 ${FOCUS_RING}`}
      onClick={(event) => {
        event.preventDefault();
        onShow(elementId);
      }}
    >
      {children}
    </a>
  );
}
