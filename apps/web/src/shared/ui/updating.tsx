import { cn } from '@/shared/ui/cn';
import { Spinner } from '@/shared/ui/spinner';

/**
 * A reload nobody asked for, while the content stays. It is seen only once it takes two seconds and
 * is never announced. The caller places it where it moves nothing.
 */
export const Updating = ({ className }: Readonly<{ className?: string }>) => (
  <span
    aria-hidden="true"
    className={cn(
      'seen-when-slow inline-flex items-center gap-1.5 text-label text-muted',
      className,
    )}
  >
    <Spinner size="small" />
    Updating…
  </span>
);
