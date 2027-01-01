import type { ReactNode } from 'react';

import { cx } from './styles';

/** The host's slow change of brightness; without motion the bars stand still. */
export const SKELETON_BAR = 'block bg-line motion-safe:animate-skeleton';

interface PartProps {
  readonly className?: string;
}

/** The shape of what is being read. A screen reader hears the words beside it instead. */
export const Shape = ({ className, children }: PartProps & Readonly<{ children: ReactNode }>) => (
  <span aria-hidden="true" className={cx('seen-after-a-moment block', className)}>
    {children}
  </span>
);

/** One line of text. With the text class of the real words it is exactly as high as they are. */
export const Line = ({ className }: PartProps) => (
  <span className={cx('flex h-[1lh] max-w-full items-center', className)}>
    <span className={cx(SKELETON_BAR, 'h-[0.7em] w-full')} />
  </span>
);
