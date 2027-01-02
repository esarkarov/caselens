'use client';

import { useId, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';

import { DECISION_PANEL_PLACE } from '../constants/request-layout';

interface DecisionPanelFrameProps {
  title: string;
  isActive: boolean;
  children: ReactNode;
}

export function DecisionPanelFrame({
  title,
  isActive,
  children,
}: Readonly<DecisionPanelFrameProps>) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'flex flex-col gap-2.5 border-l-5 bg-pane px-5 pt-4.5 pb-5 text-ink2',
        DECISION_PANEL_PLACE,
        isActive ? 'border-accent' : 'border-line',
      )}
    >
      <h3 id={headingId} className="text-queue-subject text-ink">
        {title}
      </h3>
      {children}
    </section>
  );
}
