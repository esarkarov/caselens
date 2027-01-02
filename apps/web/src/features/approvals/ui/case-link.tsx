'use client';

import Link from 'next/link';

import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { unbroken } from '@/shared/ui/unbroken';

import type { ApprovalRequest } from '../models/approval-request';

interface CaseLinkProps {
  approvalRequest: ApprovalRequest;
}

export function CaseLink({ approvalRequest }: Readonly<CaseLinkProps>) {
  return (
    <Link
      className={`font-mono font-medium text-accent underline underline-offset-3 ${FOCUS_RING}`}
      href={`/cases/${approvalRequest.caseId}`}
    >
      {unbroken(approvalRequest.caseReference)}
    </Link>
  );
}
