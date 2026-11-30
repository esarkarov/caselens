import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { ActionRef } from './catalog';
import { getElement, type Surface } from './ui-schema';

export type Role = 'tier1' | 'tier2' | 'manager';
const ROLE_ORDER: readonly Role[] = ['tier1', 'tier2', 'manager'];

export interface Principal {
  userId: string;
  role: Role;
}

type Authz = { ok: true } | { ok: false; reason: string; requiredRole?: Role };

export interface ActionDef<A extends z.ZodType = z.ZodType> {
  id: ActionRef['actionId'];
  args: A;
  risk: 'low' | 'consequential';
  authorize(principal: Principal, args: z.output<A>): Authz;
  /** The text on the approval card comes from here, never from the model. */
  describe(args: z.output<A>): string;
}

const refundArgs = z.strictObject({
  orderId: z.string().regex(/^ord_[a-z0-9]{6,20}$/),
  amountCents: z.number().int().positive().max(1_000_000),
});

/** Example limits for the synthetic domain. */
const REFUND_LIMIT_CENTS: Record<Role, number> = { tier1: 5_000, tier2: 50_000, manager: 500_000 };

export const issueRefund: ActionDef<typeof refundArgs> = {
  id: 'issueRefund',
  args: refundArgs,
  risk: 'consequential',
  authorize(principal, args) {
    if (args.amountCents <= REFUND_LIMIT_CENTS[principal.role]) return { ok: true };
    const requiredRole = ROLE_ORDER.find((r) => args.amountCents <= REFUND_LIMIT_CENTS[r]);
    return requiredRole
      ? { ok: false, reason: 'over_limit', requiredRole }
      : { ok: false, reason: 'over_all_limits' };
  },
  describe: (args) => `Refund ${(args.amountCents / 100).toFixed(2)} for order ${args.orderId}`,
};

export type ActionRegistry = Readonly<Record<string, ActionDef>>;

export type Decision =
  | { kind: 'execute'; actionId: string; args: unknown; summary: string; idempotencyKey: string }
  | { kind: 'needs_higher_approval'; requiredRole: Role; summary: string }
  | { kind: 'deny'; reason: 'element_missing' | 'not_offered' | 'unknown_action' | 'invalid_args' | 'forbidden' };

/**
 * Valid UI is not permission. This runs on the server, against the surface the server stored,
 * never against anything the browser says about the surface.
 */
export function decideAction(input: {
  surface: Surface;
  elementId: string;
  requestedArgs: unknown;
  principal: Principal;
  idempotencyKey: string;
  registry: ActionRegistry;
}): Decision {
  const el = getElement(input.surface, input.elementId);
  if (!el || el.type !== 'ApprovalCard') return { kind: 'deny', reason: 'element_missing' };

  const offered = ActionRef.safeParse((el.props as { action?: unknown }).action);
  if (!offered.success) return { kind: 'deny', reason: 'not_offered' };
  // The client may only trigger exactly what the stored surface offers.
  if (!isDeepStrictEqual(offered.data.args, input.requestedArgs)) return { kind: 'deny', reason: 'not_offered' };

  if (!Object.hasOwn(input.registry, offered.data.actionId)) return { kind: 'deny', reason: 'unknown_action' };
  const def = input.registry[offered.data.actionId]!;

  const args = def.args.safeParse(offered.data.args);
  if (!args.success) return { kind: 'deny', reason: 'invalid_args' };

  const authz = def.authorize(input.principal, args.data);
  const summary = def.describe(args.data);
  if (!authz.ok) {
    return authz.requiredRole
      ? { kind: 'needs_higher_approval', requiredRole: authz.requiredRole, summary }
      : { kind: 'deny', reason: 'forbidden' };
  }
  return { kind: 'execute', actionId: def.id, args: args.data, summary, idempotencyKey: input.idempotencyKey };
}
