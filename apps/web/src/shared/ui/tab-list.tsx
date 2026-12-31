'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';

import { FOCUS_RING } from '@/shared/ui/focus-ring';

const TAB = [
  'h-11 shrink-0 border-b-3 border-transparent font-semibold whitespace-nowrap text-muted',
  'hover:text-ink aria-selected:border-accent aria-selected:text-ink',
  FOCUS_RING,
].join(' ');

/**
 * The list scrolls and so cuts off what stands out: its padding holds the focus ring, also after
 * the browser scrolled to a focused tab. Below 390 px the tabs stand closer, so that four fit.
 */
const LIST = '-m-1.5 flex scroll-px-1.5 gap-x-5.5 overflow-x-auto p-1.5 max-[389px]:gap-x-2';

/** The padding of `LIST` in pixels. */
const RING_SPACE = 6;

/** Scrolls the list, never the page, until the tab and its focus ring are whole. */
function showWhole(list: HTMLElement, tab: HTMLElement) {
  const frame = list.getBoundingClientRect();
  const own = tab.getBoundingClientRect();
  const before = own.left - RING_SPACE - frame.left;
  const after = own.right + RING_SPACE - frame.right;
  if (before < 0) list.scrollLeft += before;
  else if (after > 0) list.scrollLeft += after;
}

/** Where a key leads from the tab at `at`, or null for a key that is not the tab list's. */
function tabAfter(key: string, at: number, last: number): number | null {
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

export interface TabListProps<Key extends string> {
  readonly label: string;
  readonly tabs: readonly { readonly key: Key; readonly label: string }[];
  readonly selected: Key;
  readonly tabId: (key: Key) => string;
  readonly panelId: (key: Key) => string;
  readonly onSelect: (key: Key) => void;
}

/**
 * The tabs pattern, written here because Radix Tabs puts `style` attributes into the server's
 * HTML, which the Content-Security-Policy blocks.
 */
export function TabList<Key extends string>({
  label,
  tabs,
  selected,
  tabId,
  panelId,
  onSelect,
}: TabListProps<Key>) {
  const list = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = tabs.findIndex(({ key }) => key === selected);

  useEffect(() => {
    const tab = buttons.current[chosen];
    if (list.current && tab) showWhole(list.current, tab);
  }, [chosen]);

  const onKeyDown = (event: KeyboardEvent, at: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = tabAfter(event.key, at, tabs.length - 1);
    const tab = next === null ? undefined : tabs[next];
    if (next === null || tab === undefined) return;
    event.preventDefault();
    buttons.current[next]?.focus();
    onSelect(tab.key);
  };

  return (
    <div className="border-b border-line text-body">
      <div ref={list} role="tablist" aria-label={label} className={LIST}>
        {tabs.map((tab, at) => (
          <button
            key={tab.key}
            ref={(element) => {
              buttons.current[at] = element;
            }}
            type="button"
            role="tab"
            id={tabId(tab.key)}
            aria-selected={tab.key === selected}
            aria-controls={panelId(tab.key)}
            tabIndex={tab.key === selected ? 0 : -1}
            className={TAB}
            onClick={() => {
              if (tab.key !== selected) onSelect(tab.key);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, at);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
}
