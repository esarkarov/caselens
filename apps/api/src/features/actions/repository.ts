import type { ActionId, ActionStatus, ApprovalStatus, DenialReason } from '@caselens/contracts';
import {
  actions,
  alias,
  and,
  approvals,
  asc,
  cases,
  desc,
  eq,
  inArray,
  sessions,
  sql,
  user,
  type Executor,
  type SQL,
  type Transaction,
} from '@caselens/db';

import type { PastAction } from './history';

export type ActionRow = typeof actions.$inferSelect;
export type ActionInsert = Omit<
  typeof actions.$inferInsert,
  'organizationId' | 'createdAt' | 'updatedAt'
>;
export type ApprovalRow = typeof approvals.$inferSelect;

export interface StoredAction {
  readonly row: ActionRow;
  readonly requesterName: string;
  readonly approval: ApprovalRow | null;
  readonly deciderName: string | null;
}

export interface QueuedApproval extends StoredAction {
  readonly caseId: string;
  readonly caseRef: string;
  /** The running total of the order without this action; it means something for a refund only. */
  readonly earlierRefundMinor: number;
}

/** An identical action in one of these statuses blocks a new one (`actions_one_live_offer_uq`). */
export const LIVE_STATUSES = [
  'executing',
  'pending_approval',
  'executed',
] as const satisfies readonly ActionStatus[];

export const LIVE_OFFER_CONSTRAINT = 'actions_one_live_offer_uq';
export const IDEMPOTENCY_CONSTRAINT = 'actions_session_idempotency_uq';

const decider = alias(user, 'decider');

const storedColumns = {
  row: actions,
  requesterName: user.name,
  approval: approvals,
  deciderName: decider.name,
};

const approvalOfAction = and(
  eq(approvals.organizationId, actions.organizationId),
  eq(approvals.actionRecordId, actions.id),
);

const counted = alias(actions, 'counted');

/**
 * The refunds of an order that count toward its running total. The order and the action left out are
 * values, or columns of the query around this one, so the queue shows what the limit check adds.
 */
const committedRefunds = (
  executor: Executor,
  organizationId: string,
  orderRef: string | typeof actions.targetRef,
  excludedActionId?: string | typeof actions.id,
) =>
  executor
    .select({ total: sql<string>`coalesce(sum(${counted.amountMinor}), 0)` })
    .from(counted)
    .where(
      and(
        eq(counted.organizationId, organizationId),
        eq(counted.actionId, 'issueRefund'),
        eq(counted.targetRef, orderRef),
        inArray(counted.status, [...LIVE_STATUSES]),
        excludedActionId === undefined ? undefined : sql`${counted.id} <> ${excludedActionId}`,
      ),
    );

export function createActionsRepository() {
  const selectStored = (executor: Executor) =>
    executor
      .select(storedColumns)
      .from(actions)
      .innerJoin(user, eq(user.id, actions.requestedBy))
      .leftJoin(approvals, approvalOfAction)
      .leftJoin(decider, eq(decider.id, approvals.decidedBy));

  return {
    async findByKey(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      idempotencyKey: string,
    ): Promise<StoredAction | undefined> {
      const [found] = await selectStored(executor)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(actions.sessionId, sessionId),
            eq(actions.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      return found;
    },

    async findById(
      executor: Executor,
      organizationId: string,
      id: string,
    ): Promise<StoredAction | undefined> {
      const [found] = await selectStored(executor)
        .where(and(eq(actions.organizationId, organizationId), eq(actions.id, id)))
        .limit(1);
      return found;
    },

    async findByApprovalId(
      executor: Executor,
      organizationId: string,
      approvalId: string,
    ): Promise<StoredAction | undefined> {
      const [found] = await selectStored(executor)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(approvals.organizationId, organizationId),
            eq(approvals.id, approvalId),
          ),
        )
        .limit(1);
      return found;
    },

    /** The request still pending approval for this offer of the session, if any. */
    async findPendingByOffer(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      offer: { actionId: ActionId; argsHash: string },
    ): Promise<StoredAction | undefined> {
      const [found] = await selectStored(executor)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(actions.sessionId, sessionId),
            eq(actions.actionId, offer.actionId),
            eq(actions.argsHash, offer.argsHash),
            eq(actions.status, 'pending_approval'),
          ),
        )
        .limit(1);
      return found;
    },

    /** A stored denial of the same actor, action, arguments and reason in the session, if any. */
    async findDenial(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      denial: { requestedBy: string; actionId: ActionId; argsHash: string; reason: DenialReason },
    ): Promise<StoredAction | undefined> {
      const [found] = await selectStored(executor)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(actions.sessionId, sessionId),
            eq(actions.requestedBy, denial.requestedBy),
            eq(actions.actionId, denial.actionId),
            eq(actions.argsHash, denial.argsHash),
            eq(actions.status, 'denied'),
            eq(actions.denialReason, denial.reason),
          ),
        )
        .orderBy(asc(actions.createdAt), asc(actions.id))
        .limit(1);
      return found;
    },

    /**
     * The session's rejected actions, the most recently decided first. A rejected proposal has no
     * approval: it was decided when it was stored.
     */
    listRejected(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      limit: number,
    ): Promise<StoredAction[]> {
      return selectStored(executor)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(actions.sessionId, sessionId),
            eq(actions.status, 'rejected'),
          ),
        )
        .orderBy(sql`coalesce(${approvals.decidedAt}, ${actions.createdAt}) desc`, desc(actions.id))
        .limit(limit);
    },

    listForSession(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      limit: number,
    ): Promise<StoredAction[]> {
      return selectStored(executor)
        .where(and(eq(actions.organizationId, organizationId), eq(actions.sessionId, sessionId)))
        .orderBy(desc(actions.createdAt), desc(actions.id))
        .limit(limit);
    },

    /**
     * The session's actions that were not rejected, the live ones first and then the newest, with
     * the number of all of them on every row. A case has one session, so this is the case.
     */
    listPast(
      executor: Executor,
      organizationId: string,
      sessionId: string,
      limit: number,
    ): Promise<(PastAction & { total: string })[]> {
      return executor
        .select({
          actionId: actions.actionId,
          summary: actions.summary,
          status: sql<PastAction['status']>`${actions.status}`,
          createdAt: actions.createdAt,
          executedAt: actions.executedAt,
          updatedAt: actions.updatedAt,
          decidedAt: approvals.decidedAt,
          total: sql<string>`(count(*) over ())::text`,
        })
        .from(actions)
        .leftJoin(approvals, approvalOfAction)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(actions.sessionId, sessionId),
            sql`${actions.status} <> 'rejected'`,
          ),
        )
        .orderBy(
          desc(inArray(actions.status, [...LIVE_STATUSES])),
          desc(actions.createdAt),
          desc(actions.id),
        )
        .limit(limit);
    },

    /** The approval queue of one organization, oldest first, with the case of each request. */
    async listApprovals(
      executor: Executor,
      organizationId: string,
      filter: {
        status: ApprovalStatus;
        after?: { createdAt: Date; id: string } | undefined;
        limit: number;
      },
    ): Promise<QueuedApproval[]> {
      const conditions: SQL[] = [
        eq(approvals.organizationId, organizationId),
        eq(approvals.status, filter.status),
        eq(actions.organizationId, organizationId),
      ];
      if (filter.after) {
        conditions.push(
          sql`(${approvals.createdAt}, ${approvals.id}) > (${filter.after.createdAt}, ${filter.after.id})`,
        );
      }
      const rows = await executor
        .select({
          ...storedColumns,
          caseId: cases.id,
          caseRef: cases.externalRef,
          earlierRefundMinor: sql<string>`(${committedRefunds(executor, organizationId, actions.targetRef, actions.id)})`,
        })
        .from(approvals)
        .innerJoin(actions, approvalOfAction)
        .innerJoin(user, eq(user.id, actions.requestedBy))
        .leftJoin(decider, eq(decider.id, approvals.decidedBy))
        .innerJoin(
          sessions,
          and(
            eq(sessions.organizationId, actions.organizationId),
            eq(sessions.id, actions.sessionId),
          ),
        )
        .innerJoin(
          cases,
          and(eq(cases.organizationId, sessions.organizationId), eq(cases.id, sessions.caseId)),
        )
        .where(and(...conditions))
        .orderBy(asc(approvals.createdAt), asc(approvals.id))
        .limit(filter.limit);
      return rows.map((row) => ({ ...row, earlierRefundMinor: Number(row.earlierRefundMinor) }));
    },

    async listLive(
      executor: Executor,
      organizationId: string,
      sessionId: string,
    ): Promise<{ actionId: ActionId; argsHash: string }[]> {
      return executor
        .select({ actionId: actions.actionId, argsHash: actions.argsHash })
        .from(actions)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(actions.sessionId, sessionId),
            inArray(actions.status, [...LIVE_STATUSES]),
          ),
        );
    },

    /** Serializes refund decisions on one order of one organization until the transaction ends. */
    async lockOrder(tx: Transaction, organizationId: string, orderRef: string): Promise<void> {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${orderRef}))`,
      );
    },

    async sumCommittedRefunds(
      executor: Executor,
      organizationId: string,
      orderRef: string,
      excludedActionId?: string,
    ): Promise<number> {
      const [row] = await committedRefunds(executor, organizationId, orderRef, excludedActionId);
      return Number(row?.total ?? 0);
    },

    async insert(executor: Executor, organizationId: string, values: ActionInsert): Promise<void> {
      await executor.insert(actions).values({ ...values, organizationId });
    },

    /** Records the outcome only if the row is still `executing` at this attempt. */
    async settle(
      executor: Executor,
      organizationId: string,
      id: string,
      attempt: number,
      values: {
        status: 'executed' | 'failed';
        result: ActionRow['result'];
        executedAt: Date | null;
      },
    ): Promise<boolean> {
      const settled = await executor
        .update(actions)
        .set(values)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(actions.id, id),
            eq(actions.status, 'executing'),
            eq(actions.attempt, attempt),
          ),
        )
        .returning({ id: actions.id });
      return settled.length > 0;
    },
  };
}

export type ActionsRepository = ReturnType<typeof createActionsRepository>;
