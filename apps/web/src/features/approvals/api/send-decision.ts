import type {
  ActionResponse,
  ApprovalDecisionRequest,
  ApprovalItem,
  Case,
  SessionActionsResponse,
} from '@caselens/contracts';

import type { DecisionOutcome } from '../models/decision-outcome';
import { mapRecordToOutcome, resolveDecisionConflict } from '../utils/outcome-rules';

export interface SendDecisionPorts {
  readonly decide: (
    approvalId: string,
    decisionRequest: ApprovalDecisionRequest,
  ) => Promise<ActionResponse>;
  /** Both reads skip the cache: after a conflict only the server knows. */
  readonly readActions: (sessionId: string) => Promise<SessionActionsResponse>;
  readonly readCase: (caseId: string) => Promise<Case>;
  readonly refusedOutcome: (error: unknown) => DecisionOutcome | 'conflict';
  readonly now: () => number;
}

export async function sendDecision(
  ports: SendDecisionPorts,
  approvalRequest: ApprovalItem,
  approvalId: string,
  decisionRequest: ApprovalDecisionRequest,
): Promise<DecisionOutcome> {
  try {
    return mapRecordToOutcome((await ports.decide(approvalId, decisionRequest)).action);
  } catch (error) {
    const failureOutcome = ports.refusedOutcome(error);
    if (failureOutcome !== 'conflict') return failureOutcome;
    try {
      const [sessionActions, currentCase] = await Promise.all([
        ports.readActions(approvalRequest.action.sessionId),
        ports.readCase(approvalRequest.caseId),
      ]);
      return resolveDecisionConflict(approvalRequest, sessionActions, currentCase, ports.now());
    } catch {
      return { kind: 'not_decidable' };
    }
  }
}
