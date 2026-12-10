import type { DenialReason, Role } from '@caselens/contracts';
import {
  actions,
  and,
  approvals,
  asc,
  eq,
  sql,
  type Executor,
  type Transaction,
} from '@caselens/db';

export interface ApprovalKey {
  readonly approvalId: string;
  readonly actionRecordId: string;
}

export interface ExpiredApproval extends ApprovalKey {
  readonly organizationId: string;
  readonly sessionId: string;
}

export type ApprovalDecision =
  | {
      readonly approval: { status: 'approved'; decidedBy: string; reason: string | null };
      readonly action: { status: 'executing' } | { status: 'denied'; denialReason: DenialReason };
    }
  | {
      readonly approval: { status: 'rejected'; decidedBy: string; reason: string | null };
      readonly action: { status: 'rejected'; decisionReason: string | null };
    };

const stillPending = (organizationId: string, approvalId: string) =>
  and(
    eq(approvals.organizationId, organizationId),
    eq(approvals.id, approvalId),
    eq(approvals.status, 'pending'),
  );

export function createApprovalsRepository() {
  /** The action half of a decision; its approval was claimed in the same transaction. */
  const moveAction = async (
    tx: Transaction,
    organizationId: string,
    actionRecordId: string,
    values: Partial<typeof actions.$inferInsert>,
  ): Promise<void> => {
    const moved = await tx
      .update(actions)
      .set(values)
      .where(
        and(
          eq(actions.organizationId, organizationId),
          eq(actions.id, actionRecordId),
          eq(actions.status, 'pending_approval'),
        ),
      )
      .returning({ id: actions.id });
    if (moved.length === 0) {
      throw new Error(`Approved action ${actionRecordId} was not pending approval`);
    }
  };

  return {
    async insert(
      executor: Executor,
      organizationId: string,
      values: { id: string; actionRecordId: string; requiredRole: Role; ttlMs: number },
    ): Promise<void> {
      await executor.insert(approvals).values({
        id: values.id,
        organizationId,
        actionRecordId: values.actionRecordId,
        requiredRole: values.requiredRole,
        status: 'pending',
        expiresAt: sql`statement_timestamp() + ${values.ttlMs} * interval '1 millisecond'`,
      });
    },

    /**
     * Claims a pending approval that has not expired, by database time at this statement, and
     * moves its action in the same transaction. `false` when it was decided or has expired.
     */
    async decide(
      tx: Transaction,
      organizationId: string,
      key: ApprovalKey,
      decision: ApprovalDecision,
    ): Promise<boolean> {
      const claimed = await tx
        .update(approvals)
        .set({ ...decision.approval, decidedAt: sql`statement_timestamp()` })
        .where(
          and(
            stillPending(organizationId, key.approvalId),
            eq(approvals.actionRecordId, key.actionRecordId),
            sql`${approvals.expiresAt} > statement_timestamp()`,
          ),
        )
        .returning({ id: approvals.id });
      if (claimed.length === 0) return false;
      await moveAction(tx, organizationId, key.actionRecordId, decision.action);
      return true;
    },

    /** Marks a pending approval past `expires_at` expired, with its action. */
    async expire(tx: Transaction, organizationId: string, key: ApprovalKey): Promise<boolean> {
      const expired = await tx
        .update(approvals)
        .set({ status: 'expired', decidedAt: sql`statement_timestamp()` })
        .where(
          and(
            stillPending(organizationId, key.approvalId),
            eq(approvals.actionRecordId, key.actionRecordId),
            sql`${approvals.expiresAt} <= statement_timestamp()`,
          ),
        )
        .returning({ id: approvals.id });
      if (expired.length === 0) return false;
      await moveAction(tx, organizationId, key.actionRecordId, { status: 'expired' });
      return true;
    },

    /**
     * The second query that may read across organizations (ADR 0007 amendment 2026-12-03), for
     * the expiry sweep only. It returns ids; each row is then written in its own organization.
     */
    findExpiredApprovals(
      executor: Executor,
      limit: number,
      organizationId?: string,
    ): Promise<ExpiredApproval[]> {
      return executor
        .select({
          organizationId: approvals.organizationId,
          sessionId: actions.sessionId,
          approvalId: approvals.id,
          actionRecordId: approvals.actionRecordId,
        })
        .from(approvals)
        .innerJoin(
          actions,
          and(
            eq(actions.organizationId, approvals.organizationId),
            eq(actions.id, approvals.actionRecordId),
          ),
        )
        .where(
          and(
            eq(approvals.status, 'pending'),
            sql`${approvals.expiresAt} <= statement_timestamp()`,
            organizationId === undefined ? undefined : eq(approvals.organizationId, organizationId),
          ),
        )
        .orderBy(asc(approvals.expiresAt))
        .limit(limit);
    },
  };
}

export type ApprovalsRepository = ReturnType<typeof createApprovalsRepository>;
