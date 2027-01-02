'use client';

import { FIELD } from '@/shared/ui/field';

import type { DecisionNotice } from '../models/queue';
import { describeTypedReason } from '../utils/decision';

interface TypedReasonProps {
  notice: DecisionNotice | null;
}

export function TypedReason({ notice }: Readonly<TypedReasonProps>) {
  if (notice === null || notice.typedReason === null) return null;

  const words = describeTypedReason(notice.outcome);
  if (words === null) return null;
  return (
    <label className="flex max-w-xl flex-col gap-1 text-label font-semibold">
      {words}
      <textarea readOnly rows={2} value={notice.typedReason} className={`font-normal ${FIELD}`} />
    </label>
  );
}
