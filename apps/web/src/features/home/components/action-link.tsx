import Link from 'next/link';

import { FOCUS_RING } from '@/shared/ui/focus-ring';

/**
 * The looks of `shared/ui/button`, repeated: that one is a client component, and this page sends no
 * script of its own.
 */
const LOOK = {
  primary: 'border-accent bg-accent text-onacc hover:border-accenth hover:bg-accenth',
  outline: 'border-field bg-raise text-ink hover:border-ink',
} as const;

export interface ActionLinkProps {
  readonly href: string;
  readonly look: keyof typeof LOOK;
  readonly children: string;
}

export function ActionLink({ href, look, children }: ActionLinkProps) {
  return (
    <Link
      href={href}
      className={`inline-flex min-h-10.5 items-center justify-center rounded-control border-[1.5px] px-5 text-body font-semibold whitespace-nowrap max-lg:min-h-11.5 motion-safe:transition-colors motion-safe:duration-120 ${LOOK[look]} ${FOCUS_RING}`}
    >
      {children}
    </Link>
  );
}
