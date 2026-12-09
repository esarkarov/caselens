import type { ActionId, ActionStatus } from '@caselens/contracts';
import {
  actions,
  and,
  desc,
  eq,
  inArray,
  sql,
  user,
  type Executor,
  type Transaction,
} from '@caselens/db';

export type ActionRow = typeof actions.$inferSelect;
export type ActionInsert = Omit<
  typeof actions.$inferInsert,
  'organizationId' | 'createdAt' | 'updatedAt'
>;

export interface StoredAction {
  readonly row: ActionRow;
  readonly requesterName: string;
}

/** An identical action in one of these statuses blocks a new one (`actions_one_live_offer_uq`). */
export const LIVE_STATUSES = [
  'executing',
  'pending_approval',
  'executed',
] as const satisfies readonly ActionStatus[];

export const LIVE_OFFER_CONSTRAINT = 'actions_one_live_offer_uq';
export const IDEMPOTENCY_CONSTRAINT = 'actions_session_idempotency_uq';

export function createActionsRepository() {
  const selectStored = (executor: Executor) =>
    executor
      .select({ row: actions, requesterName: user.name })
      .from(actions)
      .innerJoin(user, eq(user.id, actions.requestedBy));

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
    ): Promise<number> {
      const [row] = await executor
        .select({ total: sql<string>`coalesce(sum(${actions.amountMinor}), 0)` })
        .from(actions)
        .where(
          and(
            eq(actions.organizationId, organizationId),
            eq(actions.actionId, 'issueRefund'),
            eq(actions.targetRef, orderRef),
            inArray(actions.status, [...LIVE_STATUSES]),
          ),
        );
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
