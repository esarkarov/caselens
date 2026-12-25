'use client';

import type { Case } from '@caselens/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { CaseBreadcrumb } from '@/features/navigation';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { CASE_STATUS_WORDS, CASE_TYPE_WORDS } from '../case-words';

export interface CaseHeaderProps {
  readonly caseId: string;
  readonly caseRecord: Case | undefined;
  /** What the run is doing, beside the type and the status of the case. */
  readonly runStatus?: ReactNode;
  /** What the session has to say, below the title. */
  readonly children?: ReactNode;
}

/**
 * The head of the workspace, as wide as the panes below it, so both change their layout at the
 * same width: the title at the left and the state at the right, or one below the other.
 */
export function CaseHeader({ caseId, caseRecord, runStatus, children }: CaseHeaderProps) {
  return (
    <div className="@container/workspace border-b border-line">
      <div className="flex flex-col gap-3 px-6.5 pt-4 pb-4 max-lg:px-4.5">
        <CaseBreadcrumb caseId={caseId} reference={caseRecord?.externalRef ?? null} onCasePage />
        <div className="flex flex-col gap-x-6 gap-y-1.5 two-panes:flex-row two-panes:items-end two-panes:justify-between three-panes:flex-row three-panes:items-end three-panes:justify-between">
          <h1 className="min-w-0 text-case-title wrap-break-word">
            {caseRecord ? `${caseRecord.externalRef}: ${caseRecord.subject}` : 'Case'}
          </h1>
          <div className="flex shrink-0 flex-wrap items-baseline gap-x-4.5 gap-y-1 text-body">
            <p className="text-ink2">
              {caseRecord
                ? `${CASE_TYPE_WORDS[caseRecord.type]}, ${CASE_STATUS_WORDS[caseRecord.status].toLowerCase()}`
                : 'Loading…'}
            </p>
            {runStatus}
            {caseRecord ? (
              <nav aria-label="Case">
                <Link
                  className={`text-accent underline ${FOCUS_RING}`}
                  href={`/cases/${caseId}/log`}
                >
                  Log and replay
                </Link>
              </nav>
            ) : null}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
