'use client';

import type { ApprovalStatus } from '@caselens/contracts';
import { useRef, type KeyboardEvent } from 'react';

import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { QUEUE_TABS } from '../queue-tabs';

const TAB = [
  'h-11 shrink-0 border-b-3 border-transparent font-semibold whitespace-nowrap text-muted',
  'hover:text-ink aria-selected:border-accent aria-selected:text-ink',
  FOCUS_RING,
  'focus-visible:-outline-offset-3',
].join(' ');

/** Where a key leads from the tab at `at`, or null for a key that is not the tab list's. */
function tabAfter(key: string, at: number): number | null {
  const last = QUEUE_TABS.length - 1;
  switch (key) {
    case 'ArrowRight':
      return at === last ? 0 : at + 1;
    case 'ArrowLeft':
      return at === 0 ? last : at - 1;
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}

export interface QueueTabListProps {
  readonly selected: ApprovalStatus;
  readonly panelId: string;
  readonly tabId: (status: ApprovalStatus) => string;
  readonly onSelect: (status: ApprovalStatus) => void;
}

/**
 * The tabs pattern, written here because Radix Tabs puts `style` attributes into the server's
 * HTML, which the Content-Security-Policy blocks.
 */
export function QueueTabList({ selected, panelId, tabId, onSelect }: QueueTabListProps) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent, at: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = tabAfter(event.key, at);
    const tab = next === null ? undefined : QUEUE_TABS[next];
    if (next === null || tab === undefined) return;
    event.preventDefault();
    tabs.current[next]?.focus();
    onSelect(tab.status);
  };

  return (
    <div
      role="tablist"
      aria-label="Requests by status"
      className="flex gap-x-5.5 overflow-x-auto border-b border-line text-body"
    >
      {QUEUE_TABS.map(({ status, label }, at) => (
        <button
          key={status}
          ref={(element) => {
            tabs.current[at] = element;
          }}
          type="button"
          role="tab"
          id={tabId(status)}
          aria-selected={status === selected}
          aria-controls={panelId}
          tabIndex={status === selected ? 0 : -1}
          className={TAB}
          onClick={() => {
            if (status !== selected) onSelect(status);
          }}
          onKeyDown={(event) => {
            onKeyDown(event, at);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
