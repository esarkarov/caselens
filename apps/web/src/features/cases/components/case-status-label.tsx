import type { CaseStatus } from '@caselens/contracts';
import { Circle, CircleCheck, Contrast, Minus, type LucideIcon } from 'lucide-react';

import { CASE_STATUS_WORDS } from '@/shared/constants/case-words';

const SHAPES: Readonly<Record<CaseStatus, LucideIcon>> = {
  open: Circle,
  pending: Contrast,
  resolved: CircleCheck,
  closed: Minus,
};

/** A word and a shape, so the status never rests on colour. */
export function CaseStatusLabel({ status }: Readonly<{ status: CaseStatus }>) {
  const Shape = SHAPES[status];
  return (
    <span className="inline-flex items-baseline gap-2 whitespace-nowrap">
      <Shape aria-hidden="true" className="size-4 shrink-0 self-center" strokeWidth={2.4} />
      {CASE_STATUS_WORDS[status]}
    </span>
  );
}
