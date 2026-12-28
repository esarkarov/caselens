import type {
  ActionRequest,
  ActionResponse,
  Interaction,
  SessionActionsResponse,
  SessionSnapshot,
} from '@caselens/contracts';

import {
  actionConflict,
  interactionConflict,
  recordOutcome,
  rejectOutcome,
  type Outcome,
} from '../domain/command-outcome';
import type { Pending } from '../domain/pending-request';

export interface SendCommandPorts {
  readonly requestAction: (body: ActionRequest) => Promise<ActionResponse>;
  readonly sendInteraction: (interaction: Interaction) => Promise<unknown>;
  /** Both reads skip the cache. */
  readonly readActions: () => Promise<SessionActionsResponse>;
  readonly readSnapshot: () => Promise<SessionSnapshot>;
  readonly errorOutcome: (error: unknown, route: Pending['route']) => Outcome | 'conflict';
}

async function outcomeOf(ports: SendCommandPorts, request: Pending): Promise<Outcome> {
  try {
    if (request.route === 'action') {
      const { action } = await ports.requestAction(request.body);
      return recordOutcome(action);
    }
    await ports.sendInteraction(request.interaction);
    return { kind: 'agent_started' };
  } catch (error) {
    const mapped = ports.errorOutcome(error, request.route);
    if (mapped !== 'conflict') return mapped;
    try {
      return request.route === 'action'
        ? actionConflict(request.body, await ports.readActions())
        : interactionConflict(request.interaction, await ports.readSnapshot());
    } catch {
      return request.route === 'action' ? { kind: 'key_reused' } : { kind: 'agent_refused' };
    }
  }
}

export async function sendCommand(ports: SendCommandPorts, request: Pending): Promise<Outcome> {
  const outcome = await outcomeOf(ports, request);
  return request.route === 'agent' && request.interaction.event === 'reject'
    ? rejectOutcome(outcome)
    : outcome;
}
