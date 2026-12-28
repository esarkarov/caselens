import { ActionId, newId, type Interaction, type Principal } from '@caselens/contracts';
import type { Transaction } from '@caselens/db';
import type { Logger } from 'pino';
import { z } from 'zod';

import { conflict, notFound, validationFailed } from '../../platform/errors';
import { hashJson } from '../../platform/hashing';
import { parseInput } from '../../platform/http';
import { shownMemberName } from '../../platform/member-name';
import type { AuditService } from '../audit';
import type { CaseDataSource, CasesService } from '../cases';
import type { PolicyService } from '../policy';
import type { SessionsService } from '../sessions';
import type { SurfacesService } from '../surfaces';
import { NO_LIMITS, decideAction } from './decide-action';
import { inWords } from './history';
import { toRecord, type ActionResult } from './records';
import { offerAt } from './registry';
import type { ActionsRepository, StoredAction } from './repository';

const Rejection = z.object({
  event: z.literal('reject'),
  route: z.literal('agent'),
  payload: z.strictObject({ actionId: ActionId, reason: z.string().trim().min(1).max(500) }),
});

export interface DeclineDeps {
  readonly logger: Logger;
  readonly sessions: Pick<SessionsService, 'getVisibleSession' | 'inLockedTransaction'>;
  readonly cases: Pick<CasesService, 'getVisible'>;
  readonly surfaces: Pick<SurfacesService, 'getCurrent' | 'patchSurface'>;
  readonly audit: Pick<AuditService, 'append'>;
  readonly policy: Pick<PolicyService, 'getActiveVersion'>;
  readonly caseData: Pick<CaseDataSource, 'findOrder'>;
}

/**
 * What takes the card's place. The web app recognises it by its start and its end, and compares it
 * with the stored record before it names a person (`entities/session/utils/find-rejection.ts`).
 */
export const declinedText = (stored: StoredAction): string =>
  `Proposal rejected by ${shownMemberName(stored.requesterName)} on ${inWords(stored.row.createdAt)}: ${stored.row.summary ?? ''}. Reason: ${stored.row.decisionReason ?? ''}`;

export function createDeclineCommand(deps: DeclineDeps, repository: ActionsRepository) {
  /** Without the replacement an approval could still follow, so a failure undoes the rejection. */
  const replaceCard = async (
    tx: Transaction,
    stored: StoredAction,
    rev: number,
    surfaceId: string,
  ) => {
    const { row } = stored;
    const patched = await deps.surfaces.patchSurface(
      { organizationId: row.organizationId, sessionId: row.sessionId },
      {
        surfaceId,
        baseRev: rev,
        ops: [
          {
            op: 'upsert',
            element: {
              id: row.surfaceElementId,
              type: 'Text',
              props: { text: declinedText(stored) },
            },
          },
        ],
      },
      tx,
    );
    if (patched.ok) return;
    deps.logger.warn(
      { sessionId: row.sessionId, issueCodes: patched.issues.map((issue) => issue.code) },
      'proposal not rejected: its card could not be replaced',
    );
    throw conflict('The card could not be replaced, so the rejection was not stored');
  };

  return {
    /**
     * A person rejects a proposal that nobody requested (ADR 0013, amendment of 2026-12-27). The
     * action, its audit row and the replaced card are stored together or not at all, and no run
     * starts. Everything is checked under the session lock, so a request and a rejection of the
     * same card can never both succeed.
     */
    async declineProposal(
      principal: Principal,
      sessionId: string,
      interaction: Interaction,
      requestId: string,
    ): Promise<ActionResult> {
      const { organizationId } = principal;
      const session = await deps.sessions.getVisibleSession(principal, sessionId);
      const found = await deps.cases.getVisible(principal, session.caseId);
      const { payload } = parseInput(Rejection, interaction, 'body');
      const { surfaceId, elementId, rev } = interaction;
      const requestHash = hashJson({ declined: { surfaceId, elementId, rev, ...payload } });
      const order =
        found.orderRef === null
          ? null
          : await deps.caseData.findOrder(organizationId, found.orderRef);
      const policy = await deps.policy.getActiveVersion(organizationId);
      const limits = policy?.limits.refundApprovalLimitMinor ?? NO_LIMITS;

      const stored = await deps.sessions.inLockedTransaction(
        organizationId,
        session.id,
        async (tx) => {
          const earlier = await repository.findByKey(
            tx,
            organizationId,
            session.id,
            interaction.clientEventId,
          );
          if (earlier) {
            if (
              earlier.row.requestedBy !== principal.userId ||
              earlier.row.requestHash !== requestHash
            ) {
              throw conflict('This idempotency key was used for another request');
            }
            return earlier;
          }
          if (found.status === 'closed') throw conflict('The case is closed');

          const surface = await deps.surfaces.getCurrent(organizationId, session.id, tx);
          if (surface?.surfaceId !== surfaceId) throw notFound('Surface');
          if (surface.rev !== rev) throw conflict('The surface has changed');
          const offer = offerAt(surface, elementId);
          if (offer?.component !== 'ApprovalCard') throw notFound('Action offer');
          if (offer.actionId !== payload.actionId) {
            throw validationFailed('Invalid request body', [
              { path: '/payload/actionId', message: 'Must equal the action of the offer' },
            ]);
          }
          const argsHash = hashJson(offer.args);
          const live = await repository.listLive(tx, organizationId, session.id);
          if (live.some((one) => one.actionId === offer.actionId && one.argsHash === argsHash)) {
            throw conflict('This action has already been requested');
          }
          const decision = decideAction({
            caseStatus: found.status,
            role: principal.role,
            offer,
            order,
            committedRefundMinor:
              offer.actionId === 'issueRefund' && order !== null
                ? await repository.sumCommittedRefunds(tx, organizationId, order.orderRef)
                : 0,
            limits,
          });
          if (decision.outcome === 'blocked' || decision.outcome === 'denied') {
            throw conflict('This action is not available');
          }

          const { action } = decision;
          const refund = action.actionId === 'issueRefund' ? action.args : null;
          const id = newId('actionRecord');
          await repository.insert(tx, organizationId, {
            id,
            sessionId: session.id,
            surfaceElementId: elementId,
            actionId: offer.actionId,
            args: offer.args,
            argsHash,
            requestHash,
            summary: action.summary,
            targetRef: refund?.orderId ?? null,
            amountMinor: refund?.amountMinor ?? null,
            currency: refund?.currency ?? null,
            requestedBy: principal.userId,
            status: 'rejected',
            attempt: 1,
            decisionReason: payload.reason,
            idempotencyKey: interaction.clientEventId,
          });
          const declined = await repository.findById(tx, organizationId, id);
          if (!declined) throw notFound('Action');
          await replaceCard(tx, declined, surface.rev, surfaceId);
          await deps.audit.append(
            organizationId,
            {
              actorUserId: principal.userId,
              type: 'action.declined',
              subjectType: 'action',
              subjectId: id,
              sessionId: session.id,
              requestId,
              details: { actionId: offer.actionId },
            },
            tx,
          );
          return declined;
        },
      );
      return { status: 200, action: toRecord(stored) };
    },
  };
}
