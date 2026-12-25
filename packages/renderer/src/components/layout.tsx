import type * as defs from '@caselens/catalog';
import { Tabs as RadixTabs } from 'radix-ui';
import { useCallback, useId, useState } from 'react';
import { flushSync } from 'react-dom';

import { Skeleton } from '../fallbacks';
import { SHOW_PASSAGE } from '../passages';
import type { NodeProps, PropsOf } from '../registry';
import { FOCUS_RING, TONE_BORDER, TONE_LABEL, cx } from './styles';
import { unbroken } from './unbroken';

const GAP = { none: 'gap-0', sm: 'gap-2', md: 'gap-4', lg: 'gap-6' } as const;

const ALIGN = {
  stretch: 'items-stretch',
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
} as const;

const GRID_COLUMNS = [
  'grid-cols-1',
  'grid-cols-1 sm:grid-cols-2',
  'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
] as const;

export function Stack({ props, children }: NodeProps<PropsOf<typeof defs.Stack>>) {
  return (
    <div
      className={cx(
        'flex min-w-0',
        props.direction === 'row' ? 'flex-row' : 'flex-col',
        GAP[props.gap],
        ALIGN[props.align],
        props.wrap && 'flex-wrap',
      )}
    >
      {children}
    </div>
  );
}

export function Grid({ props, children }: NodeProps<PropsOf<typeof defs.Grid>>) {
  return (
    <div className={cx('grid', GRID_COLUMNS[props.columns - 1], GAP[props.gap])}>{children}</div>
  );
}

export function Card({ props, children }: NodeProps<PropsOf<typeof defs.Card>>) {
  const titleId = useId();
  const toneLabel = TONE_LABEL[props.tone];
  return (
    <section
      aria-labelledby={props.title === undefined ? undefined : titleId}
      className={cx(
        'flex flex-col gap-3 border border-l-4 border-line bg-sheet p-4',
        // Its line and space hang in the margin, so its text starts where all the others do.
        '@min-[600px]/surface:[[data-view]>.flex-col>&]:-ml-5',
        TONE_BORDER[props.tone],
      )}
    >
      {toneLabel !== null && <p className="text-label font-semibold text-ink2">{toneLabel}</p>}
      {props.title !== undefined && (
        <h3 id={titleId} className="text-passage-heading text-ink">
          {unbroken(props.title)}
        </h3>
      )}
      {props.description !== undefined && (
        <p className="text-body text-ink2">{unbroken(props.description)}</p>
      )}
      {children.length > 0 && <div className="flex flex-col gap-4">{children}</div>}
    </section>
  );
}

export function Tabs({ props, children, emit }: NodeProps<PropsOf<typeof defs.Tabs>>) {
  const [active, setActive] = useState('0');
  const openTabOf = useCallback((root: HTMLElement | null) => {
    if (root === null) return;
    const open = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      for (const panel of root.querySelectorAll<HTMLElement>('[data-panel]')) {
        if (panel.contains(event.target) && panel.closest('[data-tabs]') === root) {
          // The panel has to be on the page before the passage in it can take the focus.
          flushSync(() => {
            setActive(panel.dataset['panel'] ?? '0');
          });
        }
      }
    };
    root.addEventListener(SHOW_PASSAGE, open);
    return () => {
      root.removeEventListener(SHOW_PASSAGE, open);
    };
  }, []);
  return (
    <RadixTabs.Root
      ref={openTabOf}
      data-tabs=""
      value={active}
      onValueChange={(value) => {
        setActive(value);
        emit('change', { index: Number(value) });
      }}
      className="flex flex-col gap-3"
    >
      <RadixTabs.List
        aria-label={props.label}
        className="flex flex-wrap gap-1 border-b border-line"
      >
        {props.tabs.map((tab, index) => (
          <RadixTabs.Trigger
            key={index}
            value={String(index)}
            className={cx(
              '-mb-px border-b-3 border-transparent px-3 py-2 text-body font-medium text-ink2 hover:text-ink data-[state=active]:border-accent data-[state=active]:text-ink forced-colors:data-[state=active]:underline forced-colors:data-[state=active]:decoration-2',
              FOCUS_RING,
            )}
          >
            {unbroken(tab.label)}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {props.tabs.map((_tab, index) => (
        // Every panel stays mounted: an edited draft keeps its text, a warning can be linked to.
        <RadixTabs.Content
          key={index}
          forceMount
          hidden={active !== String(index)}
          value={String(index)}
          data-panel={index}
          className={FOCUS_RING}
        >
          {children[index] ?? <Skeleton />}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
