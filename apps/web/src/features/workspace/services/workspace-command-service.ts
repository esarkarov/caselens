import type { ActionRef, Interaction, SessionActionsResponse, Surface } from '@caselens/contracts';

import { offerKeyOf } from '@/entities/session/rules';

import { sendCommand, type SendCommandPorts } from '../api/send-command';
import type { CommandDraft } from '../models/command-draft';
import type { Outcome } from '../models/command-outcome';
import type { Pending } from '../models/pending-request';
import { isStored, type DeclineProblem } from '../utils/decline-problem';
import { isTerminal } from '../utils/explain-command';
import { answeredKey, withEarlierId } from '../utils/request-content';

export interface WorkspaceCommandDeps extends SendCommandPorts {
  readonly storeDecline: (interaction: Interaction) => Promise<unknown>;
  readonly declineProblem: (
    error: unknown,
    interaction: Interaction,
    offer: ActionRef,
    fresh: SessionActionsResponse | null,
  ) => DeclineProblem;
  readonly currentSurface: () => Surface | null;
  readonly newId: () => string;
}

export interface SentCommand {
  readonly request: Pending;
  readonly outcome: Outcome;
}

export interface DeclineRequest {
  readonly interaction: Interaction;
  readonly offer: ActionRef;
  readonly reason: string;
}

/** `problem` is null once the server has stored the rejection. */
export interface DeclineResult {
  readonly problem: DeclineProblem | null;
}

/** Sends the commands of one case view, one at a time, and keeps what guards against a repeat. */
export class WorkspaceCommandService {
  readonly #deps: WorkspaceCommandDeps;
  #pending: Pending | null = null;
  #answered: ReadonlySet<string> = new Set();
  #busy = false;

  constructor(deps: WorkspaceCommandDeps) {
    this.#deps = deps;
  }

  get busy(): boolean {
    return this.#busy;
  }

  /** The last request got no final answer, so the same one may go out again. */
  get canRetry(): boolean {
    return this.#pending !== null;
  }

  /** What `retry` would send, if that starts a run. */
  get pendingInteraction(): Interaction | null {
    return this.#pending?.route === 'agent' ? this.#pending.interaction : null;
  }

  /** The offer that `retry` would decide, by `offerKeyOf`, if any. */
  get pendingOfferKey(): string | null {
    return this.#pending?.offerKey ?? null;
  }

  /** The offers that the server has settled, by `offerKeyOf`. */
  get answered(): ReadonlySet<string> {
    return this.#answered;
  }

  /** Null: another request is on its way, and nothing was sent. */
  async send(draft: CommandDraft): Promise<SentCommand | null> {
    if (this.#busy) return null;
    return this.#run(withEarlierId(draft, this.#pending, this.#deps.newId));
  }

  async retry(): Promise<SentCommand | null> {
    if (this.#busy || this.#pending === null) return null;
    return this.#run(this.#pending);
  }

  /** Never touches the request that `retry` would send. */
  async decline(request: DeclineRequest): Promise<DeclineResult | null> {
    if (this.#busy) return null;
    this.#busy = true;
    try {
      const problem = await this.#store(request);
      const surface = this.#deps.currentSurface();
      if (problem === null && surface !== null) {
        this.#answered = new Set([...this.#answered, offerKeyOf(surface, request.offer)]);
      }
      return { problem };
    } finally {
      this.#busy = false;
    }
  }

  async #run(request: Pending): Promise<SentCommand> {
    this.#busy = true;
    try {
      this.#pending = request;
      const outcome = await sendCommand(this.#deps, request);
      const settled = answeredKey(request, outcome);
      if (isTerminal(outcome)) this.#pending = null;
      if (settled !== null) this.#answered = new Set([...this.#answered, settled]);
      return { request, outcome };
    } finally {
      // Only this guard: without a result the request and its key must stay.
      this.#busy = false;
    }
  }

  async #store({ interaction, offer, reason }: DeclineRequest): Promise<DeclineProblem | null> {
    try {
      await this.#deps.storeDecline(interaction);
      return null;
    } catch (error) {
      const fresh = await this.#deps.readActions().catch(() => null);
      if (fresh !== null && isStored(interaction, offer, reason, fresh)) return null;
      return this.#deps.declineProblem(error, interaction, offer, fresh);
    }
  }
}
