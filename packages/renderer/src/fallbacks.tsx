import { useEffect } from 'react';

import { SKELETON_BAR, Shape } from './components/skeleton';
import { cx } from './components/styles';
import { useHost, type UnsupportedReason } from './context';

const REASON_TEXT: Readonly<Record<UnsupportedReason, string>> = {
  unknown_component: 'unknown component',
  invalid_props: 'invalid content',
  render_error: 'display error',
  depth: 'nested too deeply',
};

interface UnsupportedProps {
  readonly elementId: string;
  readonly type: string;
  readonly v: number;
  readonly reason: UnsupportedReason;
  /** The view uses a component or a property that this version of the page does not know. */
  readonly outdated?: boolean;
}

export function Unsupported({ elementId, type, v, reason, outdated = false }: UnsupportedProps) {
  const { onUnsupported } = useHost();
  useEffect(() => {
    onUnsupported({ elementId, type, v, reason });
  }, [onUnsupported, elementId, type, v, reason]);

  return (
    <div
      role="note"
      data-fallback={reason}
      className="rounded-control border-[1.5px] border-dashed border-field bg-pane px-3 py-2 text-body text-ink2"
    >
      This part of the view can’t be shown ({REASON_TEXT[reason]}).
      {outdated && ' Reload the page to try again.'}
    </div>
  );
}

export function Skeleton() {
  return (
    <div aria-busy="true" data-fallback="pending">
      <span className="sr-only">Loading…</span>
      <Shape>
        <span className={cx(SKELETON_BAR, 'h-12')} />
      </Shape>
    </div>
  );
}
