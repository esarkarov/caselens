import {
  newId,
  type ActionOffer,
  type ActionRequest,
  type ActionStatus,
  type Principal,
  type RoleLimits,
  type SessionActionsResponse,
  type Surface,
} from '@caselens/contracts';
import { isUniqueViolation, type Database, type Transaction } from '@caselens/db';
import type { Logger } from 'pino';

import type { AuthPort } from '../../platform/auth';
import {
  actionDenied,
  conflict,
  notFound,
  validationFailed,
  type AppError,
} from '../../platform/errors';
import { hashJson } from '../../platform/hashing';
import { describeFailure } from '../../platform/logging';
import type { AuditEntryInput, AuditService } from '../audit';
import type { CaseDataSource, CasesService } from '../cases';
import type { EventsService } from '../events';
import type { OrganizationsService } from '../organizations';
import type { PolicyService } from '../policy';
import type { SessionsService } from '../sessions';
import type { SurfacesService } from '../surfaces';
import { createApprovalsRepository } from './approval-repository';
import { createApprovalCommands } from './approvals';
import { NO_LIMITS, decideAction, type Decision } from './decide-action';
import type { ActionExecutorPort, ExecutionOutcome } from './executor';
import { describeHistory } from './history';
import { answerStatus, toRecord, type ActionResult } from './records';
import { readOffer, type StoredOffer, type ValidatedAction } from './registry';
import {
  IDEMPOTENCY_CONSTRAINT,
  LIVE_OFFER_CONSTRAINT,
  createActionsRepository,
  type StoredAction,
} from './repository';

const MAX_LISTED_ACTIONS = 50;
const MAX_PAST_ACTIONS = 10;

export interface ActionsServiceDeps {
  readonly logger: Logger;
  readonly sessions: Pick<SessionsService, 'getVisibleSession' | 'inLockedTransaction'>;
  readonly cases: Pick<CasesService, 'getVisible'>;
  readonly surfaces: Pick<SurfacesService, 'getCurrent' | 'patchSurface'>;
  readonly events: Pick<EventsService, 'appendServerEvent'>;
  readonly audit: Pick<AuditService, 'append' | 'appendOnce'>;
  readonly policy: Pick<PolicyService, 'getActiveVersion'>;
  readonly caseData: Pick<CaseDataSource, 'findOrder'>;
  readonly organizations: Pick<OrganizationsService, 'getApprovalTtlMs'>;
  readonly members: Pick<AuthPort, 'findMember'>;
  readonly executor: ActionExecutorPort;
}

function offerAt(surface: Surface | null, elementId: string): StoredOffer | null {
  if (surface === null || !Object.hasOwn(surface.elements, elementId)) return null;
  const element = surface.elements[elementId];
  return element ? readOffer(element) : null;
}

const statusOf = (decision: Exclude<Decision, { outcome: 'blocked' }>): ActionStatus =>
  decision.outcome === 'execute'
    ? 'executing'
    : decision.outcome === 'pending_approval'
      ? 'pending_approval'
      : 'denied';

export function createActionsService(db: Database, deps: ActionsServiceDeps) {
  const repository = createActionsRepository();
  const approvalsRepository = createApprovalsRepository();

  const load = async (organizationId: string, id: string): Promise<StoredAction> => {
    const stored = await repository.findById(db, organizationId, id);
    if (!stored) throw notFound('Action');
    return stored;
  };

  const replay = async (
    principal: Principal,
    stored: StoredAction,
    requestHash: string,
    requestId: string,
  ): Promise<ActionResult> => {
    const { row } = stored;
    if (row.requestedBy !== principal.userId || row.requestHash !== requestHash) {
      await deps.audit.appendOnce(principal.organizationId, {
        actorUserId: principal.userId,
        type: 'action.not_offered',
        subjectType: 'action',
        subjectId: row.id,
        sessionId: row.sessionId,
        requestId,
        details: { reason: 'replay_mismatch' },
      });
      throw conflict('This idempotency key was used for another request');
    }
    if (row.status === 'denied') throw actionDenied(row.denialReason ?? 'denied');
    return { status: answerStatus(row.status), action: toRecord(stored) };
  };

  /** Replaces a card that still shows the executed offer with a server-written outcome. */
  const patchCard = async (tx: Transaction, stored: StoredAction): Promise<void> => {
    const { row } = stored;
    const context = { organizationId: row.organizationId, sessionId: row.sessionId };
    const surface = await deps.surfaces.getCurrent(row.organizationId, row.sessionId, tx);
    const offer = offerAt(surface, row.surfaceElementId);
    if (!surface || offer?.actionId !== row.actionId || hashJson(offer.args) !== row.argsHash) {
      return;
    }
    const patched = await deps.surfaces.patchSurface(
      context,
      {
        surfaceId: surface.surfaceId,
        baseRev: surface.rev,
        ops: [
          {
            op: 'upsert',
            element: {
              id: row.surfaceElementId,
              type: 'Text',
              props: { text: `Done: ${row.summary ?? 'the action ran'}`, tone: 'success' },
            },
          },
        ],
      },
      tx,
    );
    if (!patched.ok) {
      deps.logger.warn(
        { actionRecordId: row.id, issueCodes: patched.issues.map((issue) => issue.code) },
        'action card not patched',
      );
    }
  };

  /**
   * The second transaction of an execution (ADR 0013, D-15): it writes only while the row is
   * still `executing` at `attempt`, so a superseded or repeated recorder changes nothing.
   */
  const settle = async (
    organizationId: string,
    actionRecordId: string,
    attempt: number,
    outcome: Exclude<ExecutionOutcome, { outcome: 'unknown' }>,
    requestId: string,
  ): Promise<boolean> => {
    const stored = await load(organizationId, actionRecordId);
    const { row } = stored;
    const status = outcome.outcome === 'done' ? 'executed' : 'failed';
    return deps.sessions.inLockedTransaction(organizationId, row.sessionId, async (tx) => {
      const settled = await repository.settle(tx, organizationId, row.id, attempt, {
        status,
        result: outcome.result,
        executedAt: status === 'executed' ? new Date() : null,
      });
      if (!settled) return false;
      await deps.events.appendServerEvent(tx, {
        organizationId,
        sessionId: row.sessionId,
        type: 'action.result',
        payload: {
          actionRecordId: row.id,
          elementId: row.surfaceElementId,
          actionId: row.actionId,
          status,
        },
      });
      if (status === 'executed') await patchCard(tx, stored);
      await deps.audit.append(
        organizationId,
        {
          actorUserId: row.requestedBy,
          type: `action.${status}`,
          subjectType: 'action',
          subjectId: row.id,
          sessionId: row.sessionId,
          requestId,
          details: { actionId: row.actionId },
        },
        tx,
      );
      return true;
    });
  };

  const execute = async (
    organizationId: string,
    actionRecordId: string,
    action: ValidatedAction,
    requestId: string,
  ): Promise<ActionResult> => {
    let outcome: ExecutionOutcome;
    try {
      outcome = await deps.executor.execute({
        organizationId,
        idempotencyKey: actionRecordId,
        action,
      });
    } catch (error) {
      deps.logger.error({ ...describeFailure(error), actionRecordId }, 'action executor threw');
      outcome = { outcome: 'unknown' };
    }
    if (outcome.outcome !== 'unknown') {
      await settle(organizationId, actionRecordId, 1, outcome, requestId);
    }
    const stored = await load(organizationId, actionRecordId);
    return { status: answerStatus(stored.row.status), action: toRecord(stored) };
  };

  const auditOfDecision = (
    decision: Exclude<Decision, { outcome: 'blocked' }>,
    context: {
      principal: Principal;
      id: string;
      sessionId: string;
      elementId: string;
      offer: StoredOffer;
      requestId: string;
      policyVersionId: string | null;
      limits: RoleLimits;
      committedRefundMinor: number;
    },
  ): AuditEntryInput => {
    const base = {
      actorUserId: context.principal.userId,
      subjectType: 'action',
      subjectId: context.id,
      sessionId: context.sessionId,
      requestId: context.requestId,
    };
    const offer = { actionId: context.offer.actionId, elementId: context.elementId };
    switch (decision.outcome) {
      case 'denied':
        return {
          ...base,
          type: 'action.denied',
          details: { ...offer, reason: decision.reason, policyVersionId: context.policyVersionId },
        };
      case 'pending_approval':
        return {
          ...base,
          type: 'approval.requested',
          details: {
            ...offer,
            requiredRole: decision.requiredRole,
            committedRefundMinor: context.committedRefundMinor,
            policy: {
              versionId: context.policyVersionId,
              refundApprovalLimitMinor: { ...context.limits },
            },
          },
        };
      case 'execute':
        return { ...base, type: 'action.requested', details: offer };
    }
  };

  return {
    settle,
    ...createApprovalCommands(db, deps, {
      repository,
      approvalsRepository,
      load,
      execute,
    }),

    async requestAction(
      principal: Principal,
      sessionId: string,
      request: ActionRequest,
      requestId: string,
    ): Promise<ActionResult> {
      const { organizationId } = principal;
      const session = await deps.sessions.getVisibleSession(principal, sessionId);
      const requestHash = hashJson({
        surfaceId: request.surfaceId,
        elementId: request.elementId,
        args: request.args,
        surfaceRev: request.surfaceRev,
      });
      const earlier = await repository.findByKey(
        db,
        organizationId,
        session.id,
        request.idempotencyKey,
      );
      if (earlier) return replay(principal, earlier, requestHash, requestId);

      const found = await deps.cases.getVisible(principal, session.caseId);
      const closedCase = (): never => {
        deps.logger.info(
          { requestId, organizationId, sessionId: session.id },
          'action request refused: the case is closed',
        );
        throw conflict('The case is closed');
      };
      if (found.status === 'closed') closedCase();

      const notOffered = async (reason: string, error: AppError): Promise<never> => {
        await deps.audit.appendOnce(organizationId, {
          actorUserId: principal.userId,
          type: 'action.not_offered',
          subjectType: 'action_offer',
          subjectId: `${request.surfaceId}/${request.elementId}`,
          sessionId: session.id,
          requestId,
          details: { reason },
        });
        throw error;
      };

      const surface = await deps.surfaces.getCurrent(organizationId, session.id);
      if (!surface || surface.surfaceId !== request.surfaceId) {
        return notOffered('unknown_surface', notFound('Surface'));
      }
      if (surface.rev !== request.surfaceRev) throw conflict('The surface has changed');
      const offer = offerAt(surface, request.elementId);
      if (!offer) return notOffered('unknown_element', notFound('Action offer'));
      const argsHash = hashJson(offer.args);
      if (hashJson(request.args) !== argsHash) {
        return notOffered(
          'differing_arguments',
          validationFailed('Invalid request body', [
            { path: '/args', message: 'Must equal the arguments of the offer' },
          ]),
        );
      }

      const order =
        found.orderRef === null
          ? null
          : await deps.caseData.findOrder(organizationId, found.orderRef);
      const policy = await deps.policy.getActiveVersion(organizationId);
      const limits = policy?.limits.refundApprovalLimitMinor ?? NO_LIMITS;
      const approvalTtlMs = await deps.organizations.getApprovalTtlMs(organizationId);
      const id = newId('actionRecord');

      let decided;
      try {
        decided = await deps.sessions.inLockedTransaction(
          organizationId,
          session.id,
          async (tx) => {
            const raced = await repository.findByKey(
              tx,
              organizationId,
              session.id,
              request.idempotencyKey,
            );
            if (raced) return { kind: 'replay', stored: raced } as const;
            const current = await deps.surfaces.getCurrent(organizationId, session.id, tx);
            if (current?.rev !== request.surfaceRev) throw conflict('The surface has changed');
            const live = await repository.listLive(tx, organizationId, session.id);
            if (live.some((one) => one.actionId === offer.actionId && one.argsHash === argsHash)) {
              throw conflict('This action has already been requested');
            }

            const refundsOrder = offer.actionId === 'issueRefund' && order !== null;
            if (refundsOrder) await repository.lockOrder(tx, organizationId, order.orderRef);
            const committedRefundMinor = refundsOrder
              ? await repository.sumCommittedRefunds(tx, organizationId, order.orderRef)
              : 0;
            const decision = decideAction({
              caseStatus: found.status,
              role: principal.role,
              offer,
              order,
              committedRefundMinor,
              limits,
            });
            if (decision.outcome === 'blocked') return closedCase();
            if (decision.outcome === 'denied') {
              const repeated = await repository.findDenial(tx, organizationId, session.id, {
                requestedBy: principal.userId,
                actionId: offer.actionId,
                argsHash,
                reason: decision.reason,
              });
              if (repeated) return { kind: 'repeated_denial', stored: repeated } as const;
            }

            const refund =
              decision.action?.actionId === 'issueRefund' ? decision.action.args : null;
            await repository.insert(tx, organizationId, {
              id,
              sessionId: session.id,
              surfaceElementId: request.elementId,
              actionId: offer.actionId,
              args: offer.args,
              argsHash,
              requestHash,
              summary: decision.action?.summary ?? null,
              targetRef: refund?.orderId ?? null,
              amountMinor: refund?.amountMinor ?? null,
              currency: refund?.currency ?? null,
              requestedBy: principal.userId,
              status: statusOf(decision),
              attempt: 1,
              denialReason: decision.outcome === 'denied' ? decision.reason : null,
              idempotencyKey: request.idempotencyKey,
            });
            if (decision.outcome === 'pending_approval') {
              await approvalsRepository.insert(tx, organizationId, {
                id: newId('approval'),
                actionRecordId: id,
                requiredRole: decision.requiredRole,
                ttlMs: approvalTtlMs,
              });
            }
            await deps.audit.append(
              organizationId,
              auditOfDecision(decision, {
                principal,
                id,
                sessionId: session.id,
                elementId: request.elementId,
                offer,
                requestId,
                policyVersionId: policy?.id ?? null,
                limits,
                committedRefundMinor,
              }),
              tx,
            );
            return { kind: 'decided', decision } as const;
          },
        );
      } catch (error) {
        if (isUniqueViolation(error, IDEMPOTENCY_CONSTRAINT)) {
          const concurrent = await repository.findByKey(
            db,
            organizationId,
            session.id,
            request.idempotencyKey,
          );
          if (concurrent) return replay(principal, concurrent, requestHash, requestId);
        }
        if (isUniqueViolation(error, LIVE_OFFER_CONSTRAINT)) {
          throw conflict('This action has already been requested');
        }
        throw error;
      }

      if (decided.kind === 'replay')
        return replay(principal, decided.stored, requestHash, requestId);
      if (decided.kind === 'repeated_denial') {
        const { row } = decided.stored;
        deps.logger.info(
          { requestId, organizationId, sessionId: session.id, actionRecordId: row.id },
          'repeated denial answered with the stored one',
        );
        throw actionDenied(row.denialReason ?? 'denied');
      }
      const { decision } = decided;
      if (decision.outcome === 'denied') throw actionDenied(decision.reason);
      if (decision.outcome === 'pending_approval') {
        return { status: 202, action: toRecord(await load(organizationId, id)) };
      }
      return execute(organizationId, id, decision.action, requestId);
    },

    /**
     * What a run is told of the case's earlier actions, or `null` without any. An action that
     * finishes later is missed: the check in `requestAction` is what prevents a repeat.
     */
    async readHistory(organizationId: string, sessionId: string): Promise<string | null> {
      const rows = await repository.listPast(db, organizationId, sessionId, MAX_PAST_ACTIONS);
      return describeHistory(rows, Number(rows[0]?.total ?? 0));
    },

    async listSessionActions(
      principal: Principal,
      sessionId: string,
    ): Promise<SessionActionsResponse> {
      const { organizationId } = principal;
      const session = await deps.sessions.getVisibleSession(principal, sessionId);
      const found = await deps.cases.getVisible(principal, session.caseId);
      const stored = await repository.listForSession(
        db,
        organizationId,
        session.id,
        MAX_LISTED_ACTIONS,
      );
      const actions = stored.map(toRecord);
      const surface = await deps.surfaces.getCurrent(organizationId, session.id);
      if (!surface) return { surfaceRev: null, offers: [], actions };

      const offered = Object.values(surface.elements).flatMap((element) => {
        const offer = readOffer(element);
        return offer ? [{ elementId: element.id, offer }] : [];
      });
      const order =
        found.orderRef === null
          ? null
          : await deps.caseData.findOrder(organizationId, found.orderRef);
      const committedRefundMinor =
        order !== null && offered.some(({ offer }) => offer.actionId === 'issueRefund')
          ? await repository.sumCommittedRefunds(db, organizationId, order.orderRef)
          : 0;
      const policy = await deps.policy.getActiveVersion(organizationId);
      const limits = policy?.limits.refundApprovalLimitMinor ?? NO_LIMITS;
      const live = await repository.listLive(db, organizationId, session.id);

      const offers = offered.map(({ elementId, offer }): ActionOffer => {
        const decision = decideAction({
          caseStatus: found.status,
          role: principal.role,
          offer,
          order,
          committedRefundMinor,
          limits,
        });
        const argsHash = hashJson(offer.args);
        const requested = live.some(
          (one) => one.actionId === offer.actionId && one.argsHash === argsHash,
        );
        const blocked =
          decision.outcome === 'blocked'
            ? 'case_closed'
            : requested
              ? 'already_requested'
              : decision.outcome === 'denied'
                ? decision.reason
                : null;
        return {
          elementId,
          actionId: offer.actionId,
          args: offer.args,
          summary: decision.outcome === 'blocked' ? null : (decision.action?.summary ?? null),
          requiredRole: decision.outcome === 'pending_approval' ? decision.requiredRole : null,
          blocked,
        };
      });
      return { surfaceRev: surface.rev, offers, actions };
    },
  };
}

export type ActionsService = ReturnType<typeof createActionsService>;
