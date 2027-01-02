'use client';

import type { Case } from '@caselens/contracts';
import Link from 'next/link';
import type { ReactNode, Ref } from 'react';

import { CaseBreadcrumb } from '@/entities/case';
import { CASE_STATUS_WORDS, CASE_TYPE_WORDS } from '@/shared/constants/case-words';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { unbroken } from '@/shared/ui/unbroken';

import { StateSkeleton, TitleSkeleton } from './workspace-skeleton';

export interface CaseHeaderProps {
  readonly caseId: string;
  readonly caseRecord: Case | undefined;
  /** The case or its session is still read; what is not known yet has its shape. */
  readonly loading?: boolean;
  /** What the run is doing, beside the type and the status of the case. */
  readonly runStatus?: ReactNode;
  /** Lets the title take the focus from a message that goes. */
  readonly titleRef?: Ref<HTMLHeadingElement>;
  /** What the session has to say, below the title. */
  readonly children?: ReactNode;
}

/**
 * The head of the workspace: the title at the left and the state at the right, or the state under
 * the title where the two do not fit on one line.
 */
export function CaseHeader({
  caseId,
  caseRecord,
  loading = false,
  runStatus,
  titleRef,
  children,
}: CaseHeaderProps) {
  return (
    <div className="@container/workspace border-b border-line">
      <div className="flex flex-col gap-3 px-6.5 pt-4 pb-4 max-lg:px-4.5">
        <CaseBreadcrumb caseId={caseId} reference={caseRecord?.externalRef ?? null} onCasePage />
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1.5">
          <div className="max-w-full min-w-0 text-case-title wrap-break-word">
            <h1
              ref={titleRef}
              tabIndex={-1}
              className={loading && !caseRecord ? 'sr-only' : FOCUS_RING_ANY}
            >
              {caseRecord ? unbroken(`${caseRecord.externalRef}: ${caseRecord.subject}`) : 'Case'}
            </h1>
            {loading && !caseRecord ? <TitleSkeleton /> : null}
          </div>
          <div className="flex max-w-full flex-wrap items-baseline gap-x-4.5 gap-y-1 text-body">
            {caseRecord ? (
              <p className="text-ink2">
                {`${CASE_TYPE_WORDS[caseRecord.type]}, ${CASE_STATUS_WORDS[caseRecord.status].toLowerCase()}`}
              </p>
            ) : loading ? (
              <StateSkeleton />
            ) : null}
            {loading ? <StateSkeleton /> : runStatus}
            {caseRecord ? (
              <nav aria-label="Case">
                <Link
                  className={`text-accent underline ${FOCUS_RING}`}
                  href={`/cases/${caseId}/log`}
                >
                  Log and replay
                </Link>
              </nav>
            ) : loading ? (
              <StateSkeleton />
            ) : null}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
