import { useEffect } from 'react';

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
}

export function Unsupported({ elementId, type, v, reason }: UnsupportedProps) {
  const { onUnsupported } = useHost();
  useEffect(() => {
    onUnsupported({ elementId, type, v, reason });
  }, [onUnsupported, elementId, type, v, reason]);

  return (
    <div
      role="note"
      data-fallback={reason}
      className="rounded-md border border-dashed border-slate-400 bg-slate-50 px-3 py-2 text-sm text-slate-700"
    >
      This part of the view can’t be shown ({REASON_TEXT[reason]}).
    </div>
  );
}

export function Skeleton() {
  return (
    <div
      aria-busy="true"
      data-fallback="pending"
      className="h-12 animate-pulse rounded-md bg-slate-100 motion-reduce:animate-none"
    >
      <span className="sr-only">Loading…</span>
    </div>
  );
}
