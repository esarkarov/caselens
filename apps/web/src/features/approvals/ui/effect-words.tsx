import { ACTION_LABELS } from '@/shared/constants/action-words';
import { unbroken } from '@/shared/ui/unbroken';
import { formatMinor } from '@/shared/utils/money';

import type { ApprovalRequest } from '../models/approval-request';
import { CaseLink } from './case-link';

interface EffectWordsProps {
  approvalRequest: ApprovalRequest;
}

export function EffectWords({ approvalRequest }: Readonly<EffectWordsProps>) {
  const { actionId, summary, refund } = approvalRequest;
  const actionLabel = ACTION_LABELS[actionId];

  if (summary === null) {
    return (
      <>
        <h2 className="text-view-heading">
          {actionLabel}: the server could not describe it, so it cannot be approved
        </h2>
        <p className="mt-2 text-lead">
          Case <CaseLink approvalRequest={approvalRequest} />
        </p>
      </>
    );
  }
  if (refund === null) {
    return (
      <>
        <h2 className="text-view-heading wrap-break-word">{unbroken(summary)}</h2>
        <p className="mt-2 text-lead">
          {actionLabel}, case <CaseLink approvalRequest={approvalRequest} />
        </p>
      </>
    );
  }
  return (
    <>
      <h2 className="text-amount wrap-anywhere">
        <span className="sr-only">{summary}</span>
        <span aria-hidden="true">
          {formatMinor(refund.amountMinor, null)}{' '}
          <span className="text-view-heading">{refund.currency}</span>
        </span>
      </h2>
      <p className="mt-2 max-w-[62ch] text-lead">
        Refund on order{' '}
        <span className="font-mono wrap-break-word">{unbroken(refund.orderId)}</span>, case{' '}
        <CaseLink approvalRequest={approvalRequest} />
      </p>
    </>
  );
}
