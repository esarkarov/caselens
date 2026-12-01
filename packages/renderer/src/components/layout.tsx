import type * as defs from '@caselens/catalog';
import { Tabs as RadixTabs } from 'radix-ui';
import { useId } from 'react';

import { Skeleton } from '../fallbacks';
import type { NodeProps, PropsOf } from '../registry';
import { FOCUS_RING, TONE_BORDER, TONE_LABEL, cx } from './styles';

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
        'flex flex-col gap-3 rounded-lg border border-l-4 border-slate-200 bg-white p-4',
        TONE_BORDER[props.tone],
      )}
    >
      {toneLabel !== null && (
        <p className="text-xs font-semibold tracking-wide text-slate-700 uppercase">{toneLabel}</p>
      )}
      {props.title !== undefined && (
        <h3 id={titleId} className="text-base font-semibold text-slate-900">
          {props.title}
        </h3>
      )}
      {props.description !== undefined && (
        <p className="text-sm text-slate-700">{props.description}</p>
      )}
      {children.length > 0 && <div className="flex flex-col gap-4">{children}</div>}
    </section>
  );
}

export function Tabs({ props, children, emit }: NodeProps<PropsOf<typeof defs.Tabs>>) {
  return (
    <RadixTabs.Root
      defaultValue="0"
      onValueChange={(value) => {
        emit('change', { index: Number(value) });
      }}
      className="flex flex-col gap-3"
    >
      <RadixTabs.List
        aria-label={props.label}
        className="flex flex-wrap gap-1 border-b border-slate-300"
      >
        {props.tabs.map((tab, index) => (
          <RadixTabs.Trigger
            key={index}
            value={String(index)}
            className={cx(
              '-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 data-[state=active]:border-sky-800 data-[state=active]:text-slate-900',
              FOCUS_RING,
            )}
          >
            {tab.label}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {props.tabs.map((_tab, index) => (
        <RadixTabs.Content
          key={index}
          value={String(index)}
          className={cx('rounded-sm', FOCUS_RING)}
        >
          {children[index] ?? <Skeleton />}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
