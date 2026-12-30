import type {
  ActionResponse,
  ApprovalDecisionRequest,
  ApprovalItem,
  Case,
  SessionActionsResponse,
} from '@caselens/contracts';

import type { DecisionOutcome } from '../models/decision-outcome';
import { conflictOutcome, recordedOutcome } from '../utils/explain-decision';

export interface SendDecisionPorts {
  readonly decide: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<ActionResponse>;
  /** Both reads skip the cache: after a conflict only the server knows. */
  readonly readActions: (sessionId: string) => Promise<SessionActionsResponse>;
  readonly readCase: (caseId: string) => Promise<Case>;
  readonly refusedOutcome: (error: unknown) => DecisionOutcome | 'conflict';
  readonly now: () => number;
}

export async function sendDecision(
  ports: SendDecisionPorts,
  item: ApprovalItem,
  approvalId: string,
  request: ApprovalDecisionRequest,
): Promise<DecisionOutcome> {
  try {
    return recordedOutcome((await ports.decide(approvalId, request)).action);
  } catch (error) {
    const refused = ports.refusedOutcome(error);
    if (refused !== 'conflict') return refused;
    try {
      const [fresh, found] = await Promise.all([
        ports.readActions(item.action.sessionId),
        ports.readCase(item.caseId),
      ]);
      return conflictOutcome(item, fresh, found, ports.now());
    } catch {
      return { kind: 'not_decidable' };
    }
  }
}
