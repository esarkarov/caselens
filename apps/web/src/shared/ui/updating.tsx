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

/**
 * `Updating` beside a count or a heading, in a flex row. It gets only what the other leaves: without
 * room for its word it wraps out of sight.
 */
export const UpdatingBeside = () => (
  <div className="flex h-6 w-0 grow flex-wrap overflow-hidden">
    <span className="h-6 w-px" />
    <Updating className="ml-2 h-6" />
  </div>
);
