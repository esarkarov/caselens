import { useId, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';

type Author = 'record' | 'policy' | 'person';

/** Design system section 6; the renderer draws the same lines in its own `authorship.tsx`. */
const LINE: Readonly<Record<Author, string>> = {
  record: 'border-l-3 border-solid border-ink2',
  policy: 'border-l-5 border-double border-ink2',
  person: 'border-l-5 border-solid border-accent',
};

const LABEL: Readonly<Record<Author, string>> = {
  record: 'Record',
  policy: 'Policy',
  person: 'Request',
};

export interface AuthoredPartProps {
  readonly author: Author;
  /** What the author did, under the name. */
  readonly detail: ReactNode;
  readonly children: ReactNode;
}

/** One part of a request with its author in the margin, or above it where there is no room. */
export function AuthoredPart({ author, detail, children }: AuthoredPartProps) {
  const labelId = useId();
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="grid pb-7.5 last:pb-0 @min-[600px]/request:grid-cols-[104px_minmax(0,1fr)]"
    >
      <p
        id={labelId}
        className="flex flex-wrap items-baseline gap-x-2 pb-1.5 text-label font-semibold text-ink @min-[600px]/request:block @min-[600px]/request:pr-3.5 @min-[600px]/request:text-right"
      >
        {LABEL[author]}{' '}
        <span className="text-detail font-normal text-muted @min-[600px]/request:block">
          {detail}
        </span>
      </p>
      <div className={cn('min-w-0 pl-3.5 @min-[600px]/request:pl-5', LINE[author])}>{children}</div>
    </div>
  );
}
