import type { JsonObject } from '@caselens/contracts';

import type { ValidatedAction } from './registry';

export interface ActionExecution {
  readonly organizationId: string;
  /** The action row's id (`actions.id`), never the client's idempotency key. */
  readonly idempotencyKey: string;
  readonly action: ValidatedAction;
}

/**
 * `done`: the effect happened. `failed`: it definitely did not. `unknown`: either may be true, so
 * the action stays `executing` (ADR 0013). A throw counts as `unknown`.
 */
export type ExecutionOutcome =
  | { readonly outcome: 'done'; readonly result: JsonObject }
  | { readonly outcome: 'failed'; readonly result: JsonObject }
  | { readonly outcome: 'unknown' };

export interface ActionExecutorPort {
  execute(execution: ActionExecution): Promise<ExecutionOutcome>;
}

export function createMockActionExecutor(): ActionExecutorPort {
  return {
    execute: ({ idempotencyKey, action }) =>
      Promise.resolve({
        outcome: 'done',
        result: { mock: true, actionId: action.actionId, reference: idempotencyKey },
      }),
  };
}
