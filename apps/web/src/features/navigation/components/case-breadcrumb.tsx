import Link from 'next/link';

import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { unbroken } from '@/shared/ui/unbroken';

const LINK = `font-medium text-accent underline underline-offset-4 ${FOCUS_RING}`;

export interface CaseBreadcrumbProps {
  readonly caseId: string;
  /** The case reference once the case has loaded, never its subject. */
  readonly reference: string | null;
  /** On the case page the reference is the current page; on its log it leads back to the case. */
  readonly onCasePage: boolean;
}

/** "Cases / HG-1001", wrapping rather than cut. */
export function CaseBreadcrumb({ caseId, reference, onCasePage }: CaseBreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body">
        <li>
          <Link className={LINK} href="/cases">
            Cases
          </Link>
        </li>
        {reference === null ? null : (
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="text-muted">
              /
            </span>
            {onCasePage ? (
              <span aria-current="page" className="font-mono font-medium text-ink">
                {unbroken(reference)}
              </span>
            ) : (
              <Link className={`${LINK} font-mono`} href={`/cases/${encodeURIComponent(caseId)}`}>
                {unbroken(reference)}
              </Link>
            )}
          </li>
        )}
      </ol>
    </nav>
  );
}
