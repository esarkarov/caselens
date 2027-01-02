import type { ApprovalDecisionRequest } from '@caselens/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { ApprovalRequest } from '../models/approval-request';
import type { DecisionOutcome } from '../models/decision';
import { approvalsRepository } from '../repositories/approvals-repository';
import { approvalKeys } from './use-approvals-query';

export type DecisionSubmission = Readonly<{
  approvalRequest: ApprovalRequest;
  decision: ApprovalDecisionRequest;
}>;

type UseSubmitDecisionMutationOptions = Readonly<{
  onSuccess: (outcome: DecisionOutcome, submission: DecisionSubmission) => void;
  onError: (error: Error, submission: DecisionSubmission) => void;
}>;

export function useSubmitDecisionMutation({
  onSuccess,
  onError,
}: UseSubmitDecisionMutationOptions) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ approvalRequest, decision }: DecisionSubmission) =>
      approvalsRepository.submitDecision(approvalRequest, decision),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    onSuccess,
    onError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: approvalKeys.all() }),
  });
}
