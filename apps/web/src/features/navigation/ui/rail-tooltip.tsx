'use client';

import { Tooltip } from 'radix-ui';
import { useState, type ReactNode } from 'react';

import { useShellPlace } from '../hooks/use-shell-place';

/**
 * In the rail, shows a control's name on hover and on focus; Escape closes it. The name itself is
 * always in the control. Not portalled, so the sidebar's colours and the rail's rules reach it.
 */
export function RailTooltip({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  const { rail } = useShellPlace();
  const [open, setOpen] = useState(false);
  return (
    <Tooltip.Provider delayDuration={200}>
      <Tooltip.Root open={rail && open} onOpenChange={setOpen}>
        <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
        <Tooltip.Content
          side="right"
          sideOffset={10}
          className="z-30 rounded-control bg-ink px-2.5 py-1 text-label font-semibold wrap-anywhere text-sheet w-max max-w-72"
        >
          {label}
        </Tooltip.Content>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
