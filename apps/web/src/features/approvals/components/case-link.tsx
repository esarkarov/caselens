'use client';

import type { ApprovalItem } from '@caselens/contracts';
import Link from 'next/link';

import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { unbroken } from '@/shared/ui/unbroken';

export const CaseLink = ({ item }: Readonly<{ item: ApprovalItem }>) => (
  <Link
    className={`font-mono font-medium text-accent underline underline-offset-3 ${FOCUS_RING}`}
    href={`/cases/${item.caseId}`}
  >
    {unbroken(item.caseRef)}
  </Link>
);
