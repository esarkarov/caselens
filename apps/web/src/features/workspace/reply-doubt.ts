import type { ActionRecord, LogEntry, SessionActionsResponse, Surface } from '@caselens/contracts';

import { offerKeyOf, sameOffer } from './command-outcome';
import { readingOrder } from './passages';
import { rejectionShown, saysProposalRejected } from './rejected-proposal';

/** An action of the view that will not happen, although a reply beside it may promise it. */
export interface NotHappening {
  readonly elementId: string;
  readonly record: ActionRecord;
  /** The view itself shows the rejection, so the decision was made on this view. */
  readonly shown: boolean;
}

export interface ReplyDoubt {
  readonly replies: readonly string[];
  readonly notHappening: readonly NotHappening[];
}

const NO_DOUBT: ReplyDoubt = { replies: [], notHappening: [] };

/** The replies that can still be sent, and the rejected or expired actions beside them. */
export function replyDoubt(
  surface: Surface | null,
  known: SessionActionsResponse | undefined,
  answered: ReadonlySet<string>,
): ReplyDoubt {
  if (surface === null || known?.surfaceRev !== surface.rev) return NO_DOUBT;
  const { offers, actions } = known;
  const order = readingOrder(surface);
  const offerOf = (id: string) => offers.find(({ elementId }) => elementId === id);

  const replies = order.filter((id) => {
    const offer = offerOf(id);
    return (
      offer?.actionId === 'sendReply' &&
      offer.blocked === null &&
      !answered.has(offerKeyOf(surface, offer))
    );
  });
  if (replies.length === 0) return NO_DOUBT;

  const notHappening = order.flatMap((elementId): NotHappening[] => {
    const element = surface.elements[elementId];
    if (element?.type === 'Text') {
      const { text } = element.props;
      const record = typeof text === 'string' ? rejectionShown(elementId, text, actions) : null;
      return record === null ? [] : [{ elementId, record, shown: true }];
    }
    const offer = element?.type === 'ApprovalCard' ? offerOf(elementId) : undefined;
    if (offer === undefined) return [];
    // The server lists the newest first; an earlier request says nothing once there is a later one.
    const record = actions.find((one) => one.elementId === elementId && sameOffer(one, offer));
    return record?.approval != null && (record.status === 'rejected' || record.status === 'expired')
      ? [{ elementId, record, shown: false }]
      : [];
  });
  return { replies, notHappening };
}

const writes = ({ event }: LogEntry, elementId: string): boolean =>
  event.type === 'surface.snapshot' ||
  (event.type === 'surface.patch' &&
    event.payload.patch.ops.some((op) => op.op === 'upsert' && op.element.id === elementId));

const decides = (entry: LogEntry, { elementId, record, shown }: NotHappening): boolean => {
  const { event } = entry;
  if (!shown) {
    return (
      event.type === 'approval.updated' &&
      event.payload.actionRecordId === record.id &&
      event.payload.status !== 'approved'
    );
  }
  return (
    event.type === 'surface.patch' &&
    event.payload.patch.ops.some(
      (op) =>
        op.op === 'upsert' &&
        op.element.id === elementId &&
        typeof op.element.props['text'] === 'string' &&
        saysProposalRejected(op.element.props['text']),
    )
  );
};

/**
 * Whether one of the replies was written before the decision, by the order of the session log, or
 * null when the log does not say.
 */
export function writtenBefore(
  replies: readonly string[],
  decision: NotHappening,
  log: readonly LogEntry[],
): boolean | null {
  const decidedAt = log.findLastIndex((entry) => decides(entry, decision));
  if (decidedAt === -1) return null;
  const writtenAt = replies.map((id) => log.findLastIndex((entry) => writes(entry, id)));
  if (writtenAt.includes(-1)) return null;
  return writtenAt.some((at) => at < decidedAt);
}
