import type {
  ActionId,
  ApprovalDecisionRequest,
  ApprovalItem,
  Case,
  DenialReason,
  JsonObject,
  ListApprovalsQuery,
  ListApprovalsResponse,
  Principal,
  Role,
} from '@caselens/contracts';
import type { Database, Transaction } from '@caselens/db';
import type { Logger } from 'pino';
import { z } from 'zod';

import type { AuthPort } from '../../platform/auth';
import { AppError, actionDenied, conflict, forbidden, notFound } from '../../platform/errors';
import { hashJson } from '../../platform/hashing';
import { decodeCursor, encodeCursor, parseInput } from '../../platform/http';
import { describeFailure } from '../../platform/logging';
import { createSweep } from '../../platform/sweep';
import type { AuditService } from '../audit';
import type { CaseDataSource, CasesService } from '../cases';
import type { EventsService } from '../events';
import type { PolicyService } from '../policy';
import type { SessionsService } from '../sessions';
import type { ApprovalKey, ApprovalsRepository } from './approval-repository';
import { NO_LIMITS, canDecideApproval, decideAction, isApproverRole } from './decide-action';
import { toDecisionNote, toRecord, type ActionResult, type DecisionNote } from './records';
import type { StoredOffer, ValidatedAction } from './registry';
import type { ActionsRepository, QueuedApproval, StoredAction } from './repository';

const EXPIRY_BATCH = 100;
const EXPIRY_REQUEST_ID = 'approval-expiry';
const RECENT_DECISIONS = 5;

const ApprovalCursor = z.object({ createdAt: z.iso.datetime(), id: z.string().min(1) });
const RequesterReason = z.string().trim().min(1).max(500);

export interface ApprovalDeps {
  readonly logger: Logger;
  readonly sessions: Pick<SessionsService, 'getVisibleSession' | 'inLockedTransaction'>;
  readonly cases: Pick<CasesService, 'getVisible'>;
  readonly events: Pick<EventsService, 'appendServerEvent'>;
  readonly audit: Pick<AuditService, 'append' | 'appendOnce'>;
  readonly policy: Pick<PolicyService, 'getActiveVersion'>;
  readonly caseData: Pick<CaseDataSource, 'findOrder'>;
  readonly members: Pick<AuthPort, 'findMember'>;
}

export interface ApprovalShared {
  readonly repository: ActionsRepository;
  readonly approvalsRepository: ApprovalsRepository;
  readonly load: (organizationId: string, id: string) => Promise<StoredAction>;
  readonly execute: (
    organizationId: string,
    actionRecordId: string,
    action: ValidatedAction,
    requestId: string,
  ) => Promise<ActionResult>;
}

type Refusal = 'self_approval' | 'approver_limit';

type Settled =
  | { readonly kind: 'refused'; readonly reason: Refusal }
  | { readonly kind: 'not_pending' }
  | { readonly kind: 'case_closed' }
  | { readonly kind: 'recorded' }
  | { readonly kind: 'execute'; readonly action: ValidatedAction };

/**
 * Only refunds wait for approval, and a refund is offered by an `ApprovalCard`. Another action
 * re-read from its row fails the registry's card rule, which denies it.
 */
const storedOfferOf = (row: StoredAction['row']): StoredOffer => ({
  component: 'ApprovalCard',
  channel: null,
  actionId: row.actionId,
  args: row.args,
});

function earlierRefundsOf({
  row,
  earlierRefundMinor,
}: QueuedApproval): Pick<ApprovalItem, 'earlierRefunds'> {
  return row.actionId === 'issueRefund' && row.currency !== null
    ? { earlierRefunds: { amountMinor: earlierRefundMinor, currency: row.currency } }
    : {};
}

const keyOf = (stored: StoredAction, approvalId: string): ApprovalKey => ({
  approvalId,
  actionRecordId: stored.row.id,
});

export function createApprovalCommands(db: Database, deps: ApprovalDeps, shared: ApprovalShared) {
  const { repository, approvalsRepository, load, execute } = shared;

  const assertApprover = (principal: Principal): void => {
    if (!isApproverRole(principal.role)) throw forbidden();
  };

  /** The case of an approval, or the same `404` for a missing, foreign or hidden one. */
  const visibleCase = async (principal: Principal, stored: StoredAction): Promise<Case> => {
    try {
      const session = await deps.sessions.getVisibleSession(principal, stored.row.sessionId);
      return await deps.cases.getVisible(principal, session.caseId);
    } catch (error) {
      if (error instanceof AppError && error.code === 'not_found') throw notFound('Approval');
      throw error;
    }
  };

  /** The requester's role now, or `null` when they left, lost every product role or the case. */
  const currentRoleOf = async (
    organizationId: string,
    userId: string,
    caseId: string,
  ): Promise<Role | null> => {
    const member = await deps.members.findMember(organizationId, userId);
    if (!member) return null;
    try {
      await deps.cases.getVisible({ organizationId, userId, role: member.role }, caseId);
      return member.role;
    } catch (error) {
      if (error instanceof AppError) return null;
      throw error;
    }
  };

  const announce = (
    tx: Transaction,
    stored: StoredAction,
    approvalId: string,
    status: 'approved' | 'rejected' | 'expired',
  ) =>
    deps.events.appendServerEvent(tx, {
      organizationId: stored.row.organizationId,
      sessionId: stored.row.sessionId,
      type: 'approval.updated',
      payload: { approvalId, actionRecordId: stored.row.id, status },
    });

  const expire = async (organizationId?: string, isStopping = () => false): Promise<number> => {
    const candidates = await approvalsRepository.findExpiredApprovals(
      db,
      EXPIRY_BATCH,
      organizationId,
    );
    let expired = 0;
    for (const candidate of candidates) {
      if (isStopping()) break;
      try {
        const done = await deps.sessions.inLockedTransaction(
          candidate.organizationId,
          candidate.sessionId,
          async (tx) => {
            if (!(await approvalsRepository.expire(tx, candidate.organizationId, candidate))) {
              return false;
            }
            await deps.events.appendServerEvent(tx, {
              organizationId: candidate.organizationId,
              sessionId: candidate.sessionId,
              type: 'approval.updated',
              payload: {
                approvalId: candidate.approvalId,
                actionRecordId: candidate.actionRecordId,
                status: 'expired',
              },
            });
            await deps.audit.append(
              candidate.organizationId,
              {
                actorUserId: null,
                type: 'approval.expired',
                subjectType: 'approval',
                subjectId: candidate.approvalId,
                sessionId: candidate.sessionId,
                requestId: EXPIRY_REQUEST_ID,
                details: { actionRecordId: candidate.actionRecordId },
              },
              tx,
            );
            return true;
          },
        );
        if (done) expired += 1;
      } catch (error) {
        deps.logger.error(
          {
            organizationId: candidate.organizationId,
            sessionId: candidate.sessionId,
            approvalId: candidate.approvalId,
            actionRecordId: candidate.actionRecordId,
            ...describeFailure(error),
          },
          'approval could not be expired',
        );
      }
    }
    return expired;
  };

  const expireAllApprovals = (isStopping: () => boolean): Promise<number> =>
    expire(undefined, isStopping);

  const expirySweep = createSweep({
    component: 'approval-expiry',
    pass: expireAllApprovals,
    onError: (error) => {
      deps.logger.error(describeFailure(error), 'approval expiry sweep failed');
    },
  });

  /**
   * The requester withdraws their own pending request with a reason. It writes inside the
   * caller's transaction, which must hold the session lock; the caller also starts the
   * feedback run in it, or refuses while a run is active (slice S5).
   */
  const rejectOwnRequest = async (
    tx: Transaction,
    principal: Principal,
    input: { sessionId: string; actionRecordId: string; reason: string; requestId: string },
  ): Promise<StoredAction> => {
    const { organizationId } = principal;
    const reason = parseInput(RequesterReason, input.reason, 'body');
    const stored = await repository.findById(tx, organizationId, input.actionRecordId);
    if (!stored || stored.row.sessionId !== input.sessionId) throw notFound('Action');
    if (stored.row.requestedBy !== principal.userId) {
      throw forbidden('Only the requester can withdraw this request');
    }
    const { approval } = stored;
    if (!approval) throw conflict('This action is not pending approval');
    const rejected = await approvalsRepository.decide(
      tx,
      organizationId,
      keyOf(stored, approval.id),
      {
        approval: { status: 'rejected', decidedBy: principal.userId, reason: null },
        action: { status: 'rejected', decisionReason: reason },
      },
    );
    if (!rejected) throw conflict('This approval is no longer pending');
    await announce(tx, stored, approval.id, 'rejected');
    await deps.audit.append(
      organizationId,
      {
        actorUserId: principal.userId,
        type: 'action.rejected',
        subjectType: 'action',
        subjectId: stored.row.id,
        sessionId: stored.row.sessionId,
        requestId: input.requestId,
        details: { actionId: stored.row.actionId, approvalId: approval.id, by: 'requester' },
      },
      tx,
    );
    const updated = await repository.findById(tx, organizationId, stored.row.id);
    if (!updated) throw notFound('Action');
    return updated;
  };

  return {
    async listApprovals(
      principal: Principal,
      query: ListApprovalsQuery,
    ): Promise<ListApprovalsResponse> {
      assertApprover(principal);
      const cursor =
        query.cursor === undefined ? undefined : decodeCursor(ApprovalCursor, query.cursor);
      const rows = await repository.listApprovals(db, principal.organizationId, {
        status: query.status,
        after: cursor && { createdAt: new Date(cursor.createdAt), id: cursor.id },
        limit: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const last = page.at(-1)?.approval;
      const nextCursor =
        rows.length > query.limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null;
      return {
        items: page.map((row) => ({
          caseId: row.caseId,
          caseRef: row.caseRef,
          action: toRecord(row),
          ...earlierRefundsOf(row),
        })),
        nextCursor,
      };
    },

    /**
     * An approver's decision (ADR 0013, D-17): never the requester's own, within the approver's
     * limit under the active policy, and only while the approval is pending and unexpired by
     * database time. An approval re-checks the requester and the rules, then executes.
     */
    async decideApproval(
      principal: Principal,
      approvalId: string,
      request: ApprovalDecisionRequest,
      requestId: string,
    ): Promise<ActionResult> {
      assertApprover(principal);
      const { organizationId } = principal;
      const stored = await repository.findByApprovalId(db, organizationId, approvalId);
      if (!stored?.approval) throw notFound('Approval');
      const found = await visibleCase(principal, stored);
      const { row } = stored;
      const log = deps.logger.child({
        requestId,
        organizationId,
        approvalId,
        actionRecordId: row.id,
      });

      const refuse = async (reason: Refusal): Promise<never> => {
        await deps.audit.appendOnce(organizationId, {
          actorUserId: principal.userId,
          type: 'approval.refused',
          subjectType: 'approval',
          subjectId: approvalId,
          sessionId: row.sessionId,
          requestId,
          details: { reason, decision: request.decision, actionId: row.actionId },
        });
        throw actionDenied(reason);
      };

      if (row.requestedBy === principal.userId) return refuse('self_approval');
      if (found.status === 'closed') {
        log.info('approval decision refused: the case is closed');
        throw conflict('The case is closed');
      }

      const requesterRole =
        request.decision === 'approve'
          ? await currentRoleOf(organizationId, row.requestedBy, found.id)
          : null;
      const order =
        found.orderRef === null
          ? null
          : await deps.caseData.findOrder(organizationId, found.orderRef);
      const policy = await deps.policy.getActiveVersion(organizationId);
      const limits = policy?.limits.refundApprovalLimitMinor ?? NO_LIMITS;
      const key = keyOf(stored, approvalId);

      const settled = await deps.sessions.inLockedTransaction(
        organizationId,
        row.sessionId,
        async (tx): Promise<Settled> => {
          const orderRef = row.actionId === 'issueRefund' ? row.targetRef : null;
          if (orderRef !== null) await repository.lockOrder(tx, organizationId, orderRef);
          const committedRefundMinor =
            orderRef === null
              ? 0
              : await repository.sumCommittedRefunds(tx, organizationId, orderRef, row.id);
          const totalMinor = committedRefundMinor + (row.amountMinor ?? 0);
          if (
            request.decision === 'approve' &&
            !canDecideApproval(principal.role, limits, totalMinor)
          ) {
            return { kind: 'refused', reason: 'approver_limit' };
          }
          const audited = {
            actorUserId: principal.userId,
            subjectType: 'approval',
            subjectId: approvalId,
            sessionId: row.sessionId,
            requestId,
          };

          if (request.decision === 'reject') {
            const rejected = await approvalsRepository.decide(tx, organizationId, key, {
              approval: { status: 'rejected', decidedBy: principal.userId, reason: request.reason },
              action: { status: 'rejected', decisionReason: null },
            });
            if (!rejected) return { kind: 'not_pending' };
            await announce(tx, stored, approvalId, 'rejected');
            await deps.audit.append(
              organizationId,
              { ...audited, type: 'approval.rejected', details: { actionId: row.actionId } },
              tx,
            );
            return { kind: 'recorded' };
          }

          const decision =
            requesterRole === null
              ? null
              : decideAction({
                  caseStatus: found.status,
                  role: requesterRole,
                  offer: storedOfferOf(row),
                  order,
                  committedRefundMinor,
                  limits,
                });
          if (decision?.outcome === 'blocked') return { kind: 'case_closed' };
          const verdict: { allowed: ValidatedAction } | { denied: DenialReason } =
            decision === null
              ? { denied: 'requester_not_authorized' }
              : decision.outcome === 'denied'
                ? { denied: decision.reason }
                : { allowed: decision.action };

          const approved = await approvalsRepository.decide(tx, organizationId, key, {
            approval: {
              status: 'approved',
              decidedBy: principal.userId,
              reason: request.reason ?? null,
            },
            action:
              'denied' in verdict
                ? { status: 'denied', denialReason: verdict.denied }
                : { status: 'executing' },
          });
          if (!approved) return { kind: 'not_pending' };
          await announce(tx, stored, approvalId, 'approved');
          await deps.audit.append(
            organizationId,
            {
              ...audited,
              type: 'approval.approved',
              details: {
                actionId: row.actionId,
                requiredRole: stored.approval?.requiredRole ?? null,
                committedRefundMinor,
                policy: { versionId: policy?.id ?? null, refundApprovalLimitMinor: { ...limits } },
              },
            },
            tx,
          );
          if ('allowed' in verdict) return { kind: 'execute', action: verdict.allowed };
          await deps.audit.append(
            organizationId,
            {
              ...audited,
              type: 'action.denied',
              subjectType: 'action',
              subjectId: row.id,
              details: {
                actionId: row.actionId,
                elementId: row.surfaceElementId,
                reason: verdict.denied,
                policyVersionId: policy?.id ?? null,
                stage: 'approval',
              },
            },
            tx,
          );
          return { kind: 'recorded' };
        },
      );

      switch (settled.kind) {
        case 'refused':
          return refuse(settled.reason);
        case 'not_pending':
          log.info('approval decision refused: not pending or expired');
          throw conflict('This approval is no longer pending');
        case 'case_closed':
          log.info('approval decision refused: the case is closed');
          throw conflict('The case is closed');
        case 'execute':
          return execute(organizationId, row.id, settled.action, requestId);
        case 'recorded':
          return { status: 200, action: toRecord(await load(organizationId, row.id)) };
      }
    },

    rejectOwnRequest,

    /**
     * The pending request behind a card's offer, for its requester only. Nothing pending answers
     * `409` (logged); anyone else is refused and audited once.
     */
    async findOwnPendingRequest(
      principal: Principal,
      input: { sessionId: string; actionId: ActionId; args: JsonObject; requestId: string },
    ): Promise<string> {
      const { organizationId } = principal;
      const stored = await repository.findPendingByOffer(db, organizationId, input.sessionId, {
        actionId: input.actionId,
        argsHash: hashJson(input.args),
      });
      if (!stored?.approval) {
        deps.logger.info(
          { requestId: input.requestId, organizationId, sessionId: input.sessionId },
          'requester reject refused: nothing pending',
        );
        throw conflict('This action is not pending approval');
      }
      if (stored.row.requestedBy !== principal.userId) {
        await deps.audit.appendOnce(organizationId, {
          actorUserId: principal.userId,
          type: 'approval.refused',
          subjectType: 'approval',
          subjectId: stored.approval.id,
          sessionId: input.sessionId,
          requestId: input.requestId,
          details: { reason: 'not_requester', decision: 'reject', actionId: input.actionId },
        });
        throw forbidden('Only the requester can withdraw this request');
      }
      return stored.row.id;
    },

    /** The session's most recent rejections, each with who decided and their role now. */
    async listRecentDecisions(organizationId: string, sessionId: string): Promise<DecisionNote[]> {
      const rows = await repository.listRejected(db, organizationId, sessionId, RECENT_DECISIONS);
      return Promise.all(
        rows.map(async (stored) => {
          const decider = stored.approval?.decidedBy ?? stored.row.requestedBy;
          const member = await deps.members.findMember(organizationId, decider);
          return toDecisionNote(stored, member?.role ?? null);
        }),
      );
    },

    /** Expires one organization's overdue approvals; for tests and scoped maintenance. */
    expireApprovalsInOrganization: (organizationId: string): Promise<number> =>
      expire(organizationId),

    /** Started by `main.ts` only: the sweep reads across organizations (ADR 0007 amendment). */
    startExpirySweep(intervalMs: number): void {
      expirySweep.start(intervalMs);
    },

    /** Waits for the sweep that is still running; the pool may close only after it. */
    stopExpirySweep: (): Promise<void> => expirySweep.stop(),
  };
}
