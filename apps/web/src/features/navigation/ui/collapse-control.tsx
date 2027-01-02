'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import { SIDEBAR_ITEM } from './app-navigation';
import { RailTooltip } from './rail-tooltip';

/**
 * Its name says what it will do. CSS shows the right name from the first painted frame, with or
 * without a stored choice, so it is right before hydration too.
 */
export function CollapseControl({ onToggle }: Readonly<{ onToggle: () => void }>) {
  return (
    <RailTooltip label="Expand sidebar">
      <button type="button" className={SIDEBAR_ITEM} onClick={onToggle}>
        <PanelLeftClose
          aria-hidden="true"
          className="size-4.5 shrink-0 rail:hidden"
          strokeWidth={1.7}
        />
        <PanelLeftOpen
          aria-hidden="true"
          className="hidden size-4.5 shrink-0 rail:block"
          strokeWidth={1.7}
        />
        <span className="rail:hidden">Collapse sidebar</span>
        <span className="hidden rail:inline rail:sr-only">Expand sidebar</span>
      </button>
    </RailTooltip>
  );
}
