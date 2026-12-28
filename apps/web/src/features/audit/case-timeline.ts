import type {
  ActionRecord,
  AuditEntry,
  LogEntry,
  RunPhase,
  ServerEvent,
  SurfaceOrigin,
  ToolName,
} from '@caselens/contracts';

import {
  authorsBySeq,
  rejectionShown,
  saysProposalRejected,
  type Author,
} from '@/entities/session/rules';
import { ACTION_LABELS } from '@/shared/constants/action-words';

import { ERROR_WORDS, actionName, reasonWords, typeWords } from './audit-words';

export type Actor =
  /** `name` is null when the record does not say which person it was. */
  | { readonly kind: 'user'; readonly name: string | null }
  | { readonly kind: 'agent' }
  /** CaseLens itself, in a run that the log proves was made without the model. */
  | { readonly kind: 'caselens' }
  /** The log does not prove who wrote a note. */
  | { readonly kind: 'unknown' }
  | { readonly kind: 'system' };

export interface TimelineStep {
  readonly id: string;
  readonly at: string;
  /** The last event of the log that has happened at this step. */
  readonly seq: number;
  readonly actor: Actor;
  /** Built from codes, server-written summaries and names; never from text the model wrote. */
  readonly what: string;
  /** The words of a note, to be shown as a quotation of its actor. */
  readonly quote: string | null;
  /** An answer of the server to a request or an approval. */
  readonly decision: boolean;
  /** A person requested, approved or rejected something. What the server answered is not one. */
  readonly byPerson: boolean;
}

export interface TimelineInput {
  /** The log from its first event on, in order. */
  readonly entries: readonly LogEntry[];
  /** False while later pages of the log are still to be loaded. */
  readonly complete: boolean;
  readonly audit: readonly AuditEntry[];
  readonly actions: readonly ActionRecord[];
}

const AGENT: Actor = { kind: 'agent' };
const SYSTEM: Actor = { kind: 'system' };

const PHASE_WORDS: Readonly<Record<RunPhase, string>> = {
  gathering: 'Started to gather facts',
  analyzing: 'Started to analyze the facts',
  composing: 'Started to compose the case view',
  validating: 'Checked the proposed case view',
};

const TOOL_WORDS: Readonly<Record<ToolName, string>> = {
  getCase: 'the case',
  getOrder: 'the order',
  getShipmentEvents: 'the shipment events',
  getCustomerHistory: 'the customer history',
  searchPolicy: 'the policy',
  publishSurface: 'a case view',
  patchSurface: 'a change to the case view',
};

const isProposal = (tool: ToolName) => tool === 'publishSurface' || tool === 'patchSurface';

const actorOf = (row: AuditEntry): Actor =>
  row.actor === null ? SYSTEM : { kind: 'user', name: row.actor.name };

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

interface Told {
  readonly actor: Actor;
  readonly what: string;
  readonly quote?: string;
  readonly decision?: boolean;
  readonly byPerson?: boolean;
}

/** The one text a patch puts in place of a rejected proposal's card, or null for another patch. */
function rejectionIn(event: ServerEvent): { elementId: string; text: string } | null {
  if (event.type !== 'surface.patch') return null;
  const [op, ...others] = event.payload.patch.ops;
  if (op?.op !== 'upsert' || others.length > 0 || op.element.type !== 'Text') return null;
  const { text } = op.element.props;
  return typeof text === 'string' && saysProposalRejected(text)
    ? { elementId: op.element.id, text }
    : null;
}

/** The audit rows written in the same transaction as an event carry the same time. */
function rowsOf(event: ServerEvent, at: string, audit: readonly AuditEntry[]): AuditEntry[] {
  return audit.filter((row) => {
    if (row.createdAt !== at) return false;
    switch (event.type) {
      case 'run.started':
        return row.type === 'run.started' && row.subjectId === event.payload.runId;
      case 'run.phase':
        return row.type === 'run.retried' && row.subjectId === event.payload.runId;
      case 'run.finished':
      case 'run.error':
      case 'run.cancelled':
        return row.type === 'run.ended' && row.subjectId === event.payload.runId;
      case 'action.result':
        return (
          row.type === `action.${event.payload.status}` &&
          row.subjectId === event.payload.actionRecordId
        );
      case 'approval.updated':
        return (
          (row.type === `approval.${event.payload.status}` &&
            row.subjectId === event.payload.approvalId) ||
          (row.type === 'action.rejected' && row.details.approvalId === event.payload.approvalId)
        );
      case 'text.delta':
      case 'tool.started':
      case 'tool.finished':
      case 'surface.snapshot':
        return false;
      case 'surface.patch':
        return row.type === 'action.declined' && rejectionIn(event) !== null;
    }
  });
}

/** True for a patch the server made itself: a settled card. */
function isServerChange(entries: readonly LogEntry[], index: number): boolean {
  const entry = entries[index];
  const before = entries[index - 1];
  if (entry?.event.type !== 'surface.patch') return false;
  if (before?.event.type !== 'action.result' || before.createdAt !== entry.createdAt) {
    return false;
  }
  const { elementId } = before.event.payload;
  return entry.event.payload.patch.ops.every(
    (op) => op.op === 'upsert' && op.element.id === elementId,
  );
}

/** Who made a view comes from the server's origin, never from the events around it. */
const SNAPSHOT_WORDS: Readonly<Record<SurfaceOrigin, (rev: number) => Told>> = {
  agent: (rev) => ({ actor: AGENT, what: `Published the case view, revision ${String(rev)}` }),
  template_view_failed: () => ({
    actor: SYSTEM,
    what: 'Put a plain case view in place of one that was not valid',
  }),
  template_model_off: () => ({
    actor: SYSTEM,
    what: 'Made a plain case view from the case record, because the AI model is switched off',
  }),
  unknown: (rev) => ({
    actor: SYSTEM,
    what: `Stored the case view, revision ${String(rev)}, without a record of who made it`,
  }),
};

/**
 * Before slice S10a a cancel of a working run was audited under the person who started the run,
 * with the request id of the start or retry. Those rows do not say who cancelled.
 */
function startRequestsOf(audit: readonly AuditEntry[]): (row: AuditEntry) => boolean {
  const key = (row: AuditEntry) => `${row.subjectId} ${row.requestId}`;
  const starts = new Set(
    audit.filter(({ type }) => type === 'run.started' || type === 'run.retried').map(key),
  );
  return (row) => starts.has(key(row));
}

function describeEvent(
  event: ServerEvent,
  row: AuditEntry | undefined,
  byServer: boolean,
  summaryOf: (actionRecordId: string, fallback: string) => string,
  isStartRequest: (row: AuditEntry) => boolean,
  author: Author,
): Told {
  const worker: Actor = author === 'caselens' ? { kind: 'caselens' } : AGENT;
  switch (event.type) {
    case 'run.started':
      return {
        actor: row ? actorOf(row) : { kind: 'user', name: null },
        what: author === 'caselens' ? 'Started a run' : 'Started a run of the agent',
      };
    case 'run.phase':
      return row
        ? { actor: actorOf(row), what: 'Retried the interrupted run' }
        : {
            actor: event.payload.phase === 'validating' ? SYSTEM : worker,
            what: PHASE_WORDS[event.payload.phase],
          };
    case 'text.delta':
      return {
        actor: { kind: author },
        what: author === 'unknown' ? 'A note was written' : 'Wrote a note',
        quote: event.payload.text,
      };
    case 'tool.started':
      return {
        actor: AGENT,
        what: `${isProposal(event.payload.tool) ? 'Proposed' : 'Asked for'} ${TOOL_WORDS[event.payload.tool]}`,
      };
    case 'tool.finished': {
      const { tool, ok, rowCount } = event.payload;
      if (isProposal(tool)) {
        return {
          actor: SYSTEM,
          what: `${ok ? 'Accepted' : 'Refused'} ${TOOL_WORDS[tool]}`,
        };
      }
      const rows =
        rowCount === undefined ? '' : `, ${String(rowCount)} ${rowCount === 1 ? 'row' : 'rows'}`;
      return {
        actor: SYSTEM,
        what: ok
          ? `Answered with ${TOOL_WORDS[tool]}${rows}`
          : `Could not answer with ${TOOL_WORDS[tool]}`,
      };
    }
    case 'surface.snapshot':
      return SNAPSHOT_WORDS[event.payload.origin ?? 'unknown'](event.payload.rev);
    case 'surface.patch':
      return byServer
        ? {
            actor: SYSTEM,
            what: `Marked the card as settled, revision ${String(event.payload.rev)}`,
          }
        : {
            actor: AGENT,
            what: `Changed the case view, revision ${String(event.payload.rev)}`,
          };
    case 'run.finished':
      return { actor: worker, what: 'Finished the run' };
    case 'run.error':
      return { actor: SYSTEM, what: `Ended the run: ${ERROR_WORDS[event.payload.code]}` };
    case 'run.cancelled':
      return {
        actor: row && !isStartRequest(row) ? actorOf(row) : { kind: 'user', name: null },
        what: 'Cancelled the run',
      };
    case 'action.result': {
      const { actionRecordId, actionId, status } = event.payload;
      const words = status === 'executed' ? 'The server executed' : 'The server could not execute';
      return {
        actor: row ? actorOf(row) : SYSTEM,
        what: `${words} the request: ${summaryOf(actionRecordId, ACTION_LABELS[actionId])}`,
        decision: true,
      };
    }
    case 'approval.updated': {
      const { actionRecordId, status } = event.payload;
      const request = summaryOf(actionRecordId, 'an action');
      const words = {
        pending: 'Asked for approval',
        approved: 'Approved',
        rejected: row?.type === 'action.rejected' ? 'Rejected their own request' : 'Rejected',
        expired: 'The approval expired',
      } as const;
      return {
        actor: status === 'expired' ? SYSTEM : row ? actorOf(row) : { kind: 'user', name: null },
        what: `${words[status]}: ${request}`,
        decision: true,
        byPerson: status === 'approved' || status === 'rejected',
      };
    }
  }
}

function describeRow(
  row: AuditEntry,
  summaryOf: (actionRecordId: string, fallback: string) => string,
): Told {
  const actor = actorOf(row);
  const action = actionName(row.details.actionId) ?? 'an action';
  const reason = typeof row.details.reason === 'string' ? reasonWords(row.details.reason) : null;
  const because = reason === null ? '' : `, because ${reason}`;
  switch (row.type) {
    case 'action.requested':
      return {
        actor,
        what: `Requested: ${summaryOf(row.subjectId, action)}`,
        decision: true,
        byPerson: true,
      };
    case 'approval.requested':
      return {
        actor,
        what: `Requested, and the server asked for approval: ${summaryOf(row.subjectId, action)}`,
        decision: true,
        byPerson: true,
      };
    case 'action.denied':
      return {
        actor,
        what: `The server denied the request: ${summaryOf(row.subjectId, action)}${because}`,
        decision: true,
      };
    case 'action.not_offered':
    case 'approval.refused':
      return { actor, what: `${typeWords(row.type)}${because}`, decision: true };
    default:
      return { actor, what: `Recorded: ${lowerFirst(typeWords(row.type))}` };
  }
}

const missingWords = (from: number, to: number) =>
  from === to
    ? `Event ${String(from)} of the log cannot be shown`
    : `Events ${String(from)} to ${String(to)} of the log cannot be shown`;

/**
 * One ordered list of what happened in a case. The log gives the order; the audit rows say who
 * acted and add the requests and refusals, which the log does not carry.
 */
export function buildTimeline({
  entries,
  complete,
  audit,
  actions,
}: TimelineInput): readonly TimelineStep[] {
  const summaries = new Map(actions.map((action) => [action.id, action.summary]));
  const summaryOf = (id: string, fallback: string) => summaries.get(id) ?? fallback;
  const isStartRequest = startRequestsOf(audit);
  const authors = authorsBySeq(entries);
  const steps: TimelineStep[] = [];
  const add = (id: string, at: string, seq: number, told: Told) => {
    steps.push({
      id,
      at,
      seq,
      actor: told.actor,
      what: told.what,
      quote: told.quote ?? null,
      decision: told.decision ?? false,
      byPerson: told.byPerson ?? false,
    });
  };

  const told = new Set(
    entries.flatMap(({ event, createdAt }) => rowsOf(event, createdAt, audit).map(({ id }) => id)),
  );
  const pending = audit
    .filter(({ id }) => !told.has(id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const addRowsBefore = (at: string | null, seq: number) => {
    for (let row = pending[0]; row && (at === null || row.createdAt < at); row = pending[0]) {
      pending.shift();
      add(row.id, row.createdAt, seq, describeRow(row, summaryOf));
    }
  };

  let seq = 0;
  entries.forEach((entry, index) => {
    addRowsBefore(entry.createdAt, seq);
    if (entry.seq > seq + 1) {
      add(`missing-${String(seq + 1)}`, entry.createdAt, seq, {
        actor: SYSTEM,
        what: missingWords(seq + 1, entry.seq - 1),
      });
    }
    seq = entry.seq;
    const [row] = rowsOf(entry.event, entry.createdAt, audit);
    const said = rejectionIn(entry.event);
    const record = said === null ? null : rejectionShown(said.elementId, said.text, actions);
    if (said !== null && (row !== undefined || record !== null)) {
      const summary = record?.summary ?? actionName(row?.details.actionId) ?? 'an action';
      add(`event-${String(entry.seq)}`, entry.createdAt, entry.seq, {
        actor: row ? actorOf(row) : { kind: 'user', name: record?.requestedBy.name ?? null },
        what: `Rejected the proposal: ${summary}`,
        decision: true,
        byPerson: true,
      });
      return;
    }
    add(
      `event-${String(entry.seq)}`,
      entry.createdAt,
      entry.seq,
      describeEvent(
        entry.event,
        row,
        isServerChange(entries, index),
        summaryOf,
        isStartRequest,
        authors.get(entry.seq) ?? 'unknown',
      ),
    );
  });
  if (complete) addRowsBefore(null, seq);
  return steps;
}
