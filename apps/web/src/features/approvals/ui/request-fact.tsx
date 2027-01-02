import type { ReactNode } from 'react';

interface RequestFactProps {
  label: string;
  children: ReactNode;
}

export function RequestFact({ label, children }: Readonly<RequestFactProps>) {
  return (
    <div className="min-w-0">
      <dt className="text-label text-muted">{label}</dt>
      <dd className="text-passage-heading wrap-break-word">{children}</dd>
    </div>
  );
}
