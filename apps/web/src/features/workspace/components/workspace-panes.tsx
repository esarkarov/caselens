'use client';

import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';

import { usePaneLayout } from '../hooks/use-pane-layout';

type Pane = 'case' | 'record' | 'activity';

/** `side` is what the right pane shows beside the case view; `tab` is what a phone shows. */
export interface PaneChoice {
  readonly tab: Pane;
  readonly side: Exclude<Pane, 'case'>;
}

export const FIRST_PANES: PaneChoice = { tab: 'case', side: 'record' };

const PANES: readonly { readonly pane: Pane; readonly label: string }[] = [
  { pane: 'case', label: 'Case' },
  { pane: 'record', label: 'Record' },
  { pane: 'activity', label: 'Activity' },
];

const STEPS: Readonly<Partial<Record<string, (at: number, count: number) => number>>> = {
  ArrowRight: (at, count) => (at + 1) % count,
  ArrowLeft: (at, count) => (at - 1 + count) % count,
  Home: () => 0,
  End: (_at, count) => count - 1,
};

/** `FOCUS_RING` on the inner edge: tabs and side panes fill an area that cuts off what stands out. */
const FOCUS_RING_INSIDE =
  'focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus';

const TAB =
  'h-12 flex-1 border-b-3 border-transparent text-body font-semibold text-muted hover:text-ink';

const SIDE_COLUMN = 'min-w-0 bg-pane border-line one-pane:flex-1 two-panes:pt-12';
const SIDE_PANE = `px-4.5 pt-5 pb-10 text-side-pane ${FOCUS_RING_INSIDE} two-panes:sticky two-panes:top-12 two-panes:max-h-[calc(100dvh-3rem)] two-panes:overflow-y-auto two-panes:max-lg:top-26 two-panes:max-lg:max-h-[calc(100dvh-6.5rem)] three-panes:sticky three-panes:top-0 three-panes:max-h-dvh three-panes:overflow-y-auto`;

/** What sticks to the top above the case view, so that a passage led to is not hidden under it. */
const PASSAGE_OFFSET =
  'max-lg:[--passage-offset:4.5rem] one-pane:[--passage-offset:4rem] one-pane:max-lg:[--passage-offset:7.5rem]';

export interface WorkspacePanesProps {
  readonly choice: PaneChoice;
  readonly onChoose: (choice: PaneChoice) => void;
  readonly caseView: ReactNode;
  readonly record: ReactNode;
  readonly activity: ReactNode;
}

/**
 * The three panes of the workspace. CSS alone decides by the workspace's own width what is drawn,
 * so every pane stays mounted, exists once and keeps what the person typed or opened in it.
 */
export function WorkspacePanes({
  choice,
  onChoose,
  caseView,
  record,
  activity,
}: WorkspacePanesProps) {
  const id = useId();
  const frame = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const layout = usePaneLayout(frame);

  const shown = PANES.filter(({ pane }) => layout !== 'two' || pane !== 'case');
  const selected = layout === 'two' ? choice.side : choice.tab;
  const asTabs = layout === 'one' || layout === 'two';
  const isTabPanel = (pane: Pane) => asTabs && shown.some((entry) => entry.pane === pane);

  const choose = (pane: Pane) => {
    onChoose({ tab: pane, side: pane === 'case' ? choice.side : pane });
  };

  const move = (event: KeyboardEvent) => {
    const at = shown.findIndex(({ pane }) => pane === selected);
    const next = STEPS[event.key]?.(at, shown.length);
    const target = next === undefined ? undefined : shown[next];
    if (!asTabs || target === undefined) return;
    event.preventDefault();
    choose(target.pane);
    document.getElementById(`${id}-${target.pane}-tab`)?.focus();
  };

  // On a phone a pane starts at its top, also when the last one had been scrolled further down.
  const lastTab = useRef(choice.tab);
  useLayoutEffect(() => {
    if (lastTab.current === choice.tab) return;
    lastTab.current = choice.tab;
    const start = frame.current?.getBoundingClientRect().top ?? 0;
    const bar = tabs.current?.getBoundingClientRect().top ?? 0;
    if (layout === 'one' && start < bar) frame.current?.scrollIntoView({ block: 'start' });
  }, [choice.tab, layout]);

  const paneProps = (pane: Pane) => ({
    id: `${id}-${pane}`,
    'aria-labelledby': `${id}-${pane}-heading`,
    ...(isTabPanel(pane) ? { role: 'tabpanel' } : {}),
  });

  return (
    <div className="@container/workspace flex flex-1 flex-col">
      <div
        ref={frame}
        data-testid="workspace-panes"
        data-layout={layout ?? undefined}
        className="flex-1 -scroll-mt-16 one-pane:flex one-pane:flex-col two-panes:grid two-panes:grid-cols-[minmax(0,1fr)_300px] three-panes:grid three-panes:grid-cols-[240px_minmax(0,1fr)_300px]"
      >
        <div
          ref={tabs}
          data-workspace-tabs=""
          {...(asTabs ? { role: 'tablist', 'aria-label': 'Panes' } : {})}
          className="sticky top-0 z-10 flex border-b border-line bg-sheet max-lg:top-14 two-panes:col-start-2 two-panes:row-start-1 two-panes:self-start two-panes:border-l two-panes:bg-pane three-panes:hidden"
          onKeyDown={move}
        >
          {PANES.map(({ pane, label }) => {
            const isTab = isTabPanel(pane);
            return (
              <button
                key={pane}
                type="button"
                id={`${id}-${pane}-tab`}
                {...(isTab
                  ? {
                      role: 'tab',
                      'aria-selected': selected === pane,
                      'aria-controls': `${id}-${pane}`,
                      tabIndex: selected === pane ? 0 : -1,
                    }
                  : {})}
                className={cn(
                  TAB,
                  FOCUS_RING_INSIDE,
                  pane === 'case' && 'two-panes:hidden',
                  choice.tab === pane && 'one-pane:border-accent one-pane:text-ink',
                  choice.side === pane && 'two-panes:border-accent two-panes:text-ink',
                )}
                onClick={() => {
                  choose(pane);
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
        <section
          {...paneProps('case')}
          className={cn(
            PASSAGE_OFFSET,
            'min-w-0 px-6.5 pt-6.5 pb-15 max-lg:px-4.5 one-pane:pt-5 one-pane:pb-8 two-panes:col-start-1 two-panes:row-start-1 three-panes:col-start-2 three-panes:row-start-1',
            choice.tab !== 'case' && 'one-pane:hidden',
          )}
        >
          <h2 id={`${id}-case-heading`} className="sr-only">
            Case view
          </h2>
          <div className="max-w-205">{caseView}</div>
        </section>
        <div
          className={cn(
            SIDE_COLUMN,
            'two-panes:col-start-2 two-panes:row-start-1 two-panes:border-l three-panes:col-start-3 three-panes:row-start-1 three-panes:border-l',
            choice.tab !== 'record' && 'one-pane:hidden',
            choice.side !== 'record' && 'two-panes:hidden',
          )}
        >
          <section {...paneProps('record')} tabIndex={0} className={SIDE_PANE}>
            <h2 id={`${id}-record-heading`} className="text-passage-heading">
              Record
            </h2>
            {record}
          </section>
        </div>
        <div
          className={cn(
            SIDE_COLUMN,
            'two-panes:col-start-2 two-panes:row-start-1 two-panes:border-l three-panes:col-start-1 three-panes:row-start-1 three-panes:border-r',
            choice.tab !== 'activity' && 'one-pane:hidden',
            choice.side !== 'activity' && 'two-panes:hidden',
          )}
        >
          <section {...paneProps('activity')} tabIndex={0} className={SIDE_PANE}>
            <h2 id={`${id}-activity-heading`} className="text-passage-heading">
              Activity
            </h2>
            {activity}
          </section>
        </div>
      </div>
    </div>
  );
}
