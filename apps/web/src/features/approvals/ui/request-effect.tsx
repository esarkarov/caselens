import type { ApprovalRequest } from '../models/approval-request';
import { AuthoredPart } from './authored-part';
import { EffectWords } from './effect-words';

interface RequestEffectProps {
  approvalRequest: ApprovalRequest;
}

export function RequestEffect({ approvalRequest }: Readonly<RequestEffectProps>) {
  return (
    <AuthoredPart author="record" detail="Effect written by the server">
      <EffectWords approvalRequest={approvalRequest} />
    </AuthoredPart>
  );
}
