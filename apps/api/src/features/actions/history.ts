import { MAX_DATA_BLOCK_CHARS, cutText } from '@caselens/agent';
import type { ActionId, ActionStatus } from '@caselens/contracts';

import { canonicalJson } from '../../platform/hashing';

const MAX_SUMMARY_CHARS = 1_000;

/** What a run is told of an earlier action; a rejection reaches it as a `DecisionNote` instead. */
export interface PastAction {
  readonly actionId: ActionId;
  readonly summary: string | null;
  readonly status: Exclude<ActionStatus, 'rejected'>;
  readonly createdAt: Date;
  readonly executedAt: Date | null;
  readonly updatedAt: Date;
  /** When its approval was decided or expired. */
  readonly decidedAt: Date | null;
}

const KIND_WORDS: Readonly<Record<ActionId, string>> = {
  issueRefund: 'refund',
  sendReply: 'reply to the customer',
  escalateCase: 'escalation',
  addNote: 'internal note',
};

/** The system prompt names these words, so a change here is a change of the prompt. */
const STATUS_WORDS: Readonly<Record<PastAction['status'], string>> = {
  executed: 'done',
  pending_approval: 'waiting for approval',
  executing: 'in progress, the result is not known yet',
  failed: 'failed, nothing changed',
  expired: 'expired without a decision, nothing changed',
  denied: 'denied by the server, nothing changed',
};

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
const TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

export const inWords = (at: Date): string => `${DATE.format(at)}, ${TIME.format(at)} UTC`;

function finishedAt(action: PastAction): Date | null {
  switch (action.status) {
    case 'pending_approval':
    case 'executing':
      return null;
    case 'executed':
      return action.executedAt;
    case 'failed':
      return action.updatedAt;
    case 'expired':
    case 'denied':
      return action.decidedAt ?? action.createdAt;
  }
}

function toEntry(action: PastAction) {
  const finished = finishedAt(action);
  return {
    kind: KIND_WORDS[action.actionId],
    summary: action.summary === null ? null : cutText(action.summary, MAX_SUMMARY_CHARS),
    status: STATUS_WORDS[action.status],
    requested: inWords(action.createdAt),
    finished: finished === null ? null : inWords(finished),
  };
}

/**
 * The data of the `action_history` block, or `null` without an action. `total` counts every action
 * the list was taken from. JSON keeps a summary from imitating an entry. Entries are left out from
 * the end, and counted, so that the block's own limit never cuts one in half.
 */
export function describeHistory(listed: readonly PastAction[], total: number): string | null {
  const entries = listed.map(toEntry);
  for (let kept = entries.length; kept > 0; kept -= 1) {
    const leftOut = total - kept;
    const data = canonicalJson({
      actions: entries.slice(0, kept),
      ...(leftOut > 0 ? { leftOut } : {}),
    });
    if (data.length <= MAX_DATA_BLOCK_CHARS) return data;
  }
  return null;
}
