import type { ApprovalItem } from '@caselens/contracts';

import { ACTION_LABELS } from '@/shared/constants/action-words';
import { unbroken } from '@/shared/ui/unbroken';
import { formatMinor } from '@/shared/utils/money';

import { isDescribedByServer } from '../utils/decision-rules';
import { parseRefundRequest } from '../utils/refund-request';
import { AuthoredPart } from './authored-part';
import { CaseLink } from './case-link';

function EffectWords({ approvalRequest }: Readonly<{ approvalRequest: ApprovalItem }>) {
  const { action } = approvalRequest;
  const label = ACTION_LABELS[action.actionId];
  const refund = parseRefundRequest(action);
  if (!isDescribedByServer(action)) {
    return (
      <>
        <h2 className="text-view-heading">
          {label}: the server could not describe it, so it cannot be approved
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
        <h2 className="text-view-heading wrap-break-word">{unbroken(action.summary)}</h2>
        <p className="mt-2 text-lead">
          {label}, case <CaseLink approvalRequest={approvalRequest} />
        </p>
      </>
    );
  }
  return (
    <>
      <h2 className="text-amount wrap-anywhere">
        <span className="sr-only">{action.summary}</span>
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

/** What approving would do, in the server's words and values. */
export const RequestEffect = ({ approvalRequest }: Readonly<{ approvalRequest: ApprovalItem }>) => (
  <AuthoredPart author="record" detail="Effect written by the server">
    <EffectWords approvalRequest={approvalRequest} />
  </AuthoredPart>
);
