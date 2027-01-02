import { useId, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';

type Author = 'record' | 'policy' | 'person';

const AUTHOR_LINES: Readonly<Record<Author, string>> = {
  record: 'border-l-3 border-solid border-ink2',
  policy: 'border-l-5 border-double border-ink2',
  person: 'border-l-5 border-solid border-accent',
};

const AUTHOR_LABELS: Readonly<Record<Author, string>> = {
  record: 'Record',
  policy: 'Policy',
  person: 'Request',
};

interface AuthoredPartProps {
  author: Author;
  detail: ReactNode;
  children: ReactNode;
}

export function AuthoredPart({ author, detail, children }: Readonly<AuthoredPartProps>) {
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
        {AUTHOR_LABELS[author]}{' '}
        <span className="text-detail font-normal text-muted @min-[600px]/request:block">
          {detail}
        </span>
      </p>
      <div className={cn('min-w-0 pl-3.5 @min-[600px]/request:pl-5', AUTHOR_LINES[author])}>
        {children}
      </div>
    </div>
  );
}
