'use client';

import { FIELD } from '@/shared/ui/field';

import type { DecisionNotice } from '../models/decision-notice';
import { describeTypedReason } from '../utils/explain-decision';

/** The reason of a rejection that failed or may have, because its dialog is closed by then. */
export function TypedReason({ notice }: Readonly<{ notice: DecisionNotice | null }>) {
  const words = notice === null ? null : describeTypedReason(notice.outcome);
  const reason = notice?.typedReason ?? null;
  if (words === null || reason === null) return null;
  return (
    <label className="flex max-w-xl flex-col gap-1 text-label font-semibold">
      {words}
      <textarea readOnly rows={2} value={reason} className={`font-normal ${FIELD}`} />
    </label>
  );
}
