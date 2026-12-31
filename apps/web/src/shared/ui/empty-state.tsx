import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  readonly icon: LucideIcon;
  /** Says that there is nothing, or that nothing matches, in one sentence. */
  readonly children: ReactNode;
  readonly detail?: string;
  /** Such as "Clear filters". An empty list that nobody filtered has none. */
  readonly action?: ReactNode;
}

/** A list the server answered with nothing in it. It has no box and no kind: it is no message. */
export const EmptyState = ({ icon: Icon, children, detail, action }: EmptyStateProps) => (
  <div className="flex items-start gap-3.5 py-8">
    <Icon aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-muted" strokeWidth={1.7} />
    <div className="flex max-w-[52ch] min-w-0 flex-col items-start gap-1.5">
      <p className="text-lead text-ink">{children}</p>
      {detail === undefined ? null : (
        <>
          {' '}
          <p className="text-body text-ink2">{detail}</p>
        </>
      )}
      {action === undefined ? null : <div className="pt-2">{action}</div>}
    </div>
  </div>
);
