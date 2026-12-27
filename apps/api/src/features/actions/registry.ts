import { ApprovalCard, DraftEditor } from '@caselens/catalog';
import {
  ACTION_ARGS,
  CURRENCY_MINOR_DIGITS,
  type ActionId,
  type BoundedJsonObject,
  type DenialReason,
  type Element,
  type Surface,
} from '@caselens/contracts';
import type { z } from 'zod';

import type { CaseOrder } from '../cases';

export interface StoredOffer {
  readonly component: 'ApprovalCard' | 'DraftEditor';
  readonly channel: 'email' | 'chat' | 'note' | null;
  readonly actionId: ActionId;
  readonly args: BoundedJsonObject;
}

type ArgsOf<A extends ActionId> = z.output<(typeof ACTION_ARGS)[A]>;

export type ValidatedAction =
  | {
      readonly actionId: 'issueRefund';
      readonly args: ArgsOf<'issueRefund'>;
      readonly summary: string;
    }
  | { readonly actionId: 'sendReply'; readonly args: ArgsOf<'sendReply'>; readonly summary: string }
  | {
      readonly actionId: 'escalateCase';
      readonly args: ArgsOf<'escalateCase'>;
      readonly summary: string;
    }
  | { readonly actionId: 'addNote'; readonly args: ArgsOf<'addNote'>; readonly summary: string };

export type Validation =
  | { readonly ok: true; readonly action: ValidatedAction }
  | { readonly ok: false; readonly reason: DenialReason };

export function readOffer(element: Element): StoredOffer | null {
  if (element.type === ApprovalCard.type && element.v === ApprovalCard.version) {
    const props = ApprovalCard.props.safeParse(element.props);
    if (!props.success) return null;
    const { actionId, args } = props.data.action;
    return { component: 'ApprovalCard', channel: null, actionId, args };
  }
  if (element.type === DraftEditor.type && element.v === DraftEditor.version) {
    const props = DraftEditor.props.safeParse(element.props);
    if (!props.success) return null;
    const { actionId, args } = props.data.action;
    return { component: 'DraftEditor', channel: props.data.channel, actionId, args };
  }
  return null;
}

export function offerAt(surface: Surface | null, elementId: string): StoredOffer | null {
  if (surface === null || !Object.hasOwn(surface.elements, elementId)) return null;
  const element = surface.elements[elementId];
  return element ? readOffer(element) : null;
}

function isSupported(offer: StoredOffer): boolean {
  switch (offer.actionId) {
    case 'issueRefund':
    case 'escalateCase':
      return offer.component === 'ApprovalCard';
    case 'sendReply':
      return (
        offer.component === 'DraftEditor' && (offer.channel === 'email' || offer.channel === 'chat')
      );
    case 'addNote':
      return offer.component === 'DraftEditor' && offer.channel === 'note';
  }
}

const formatMinor = (amountMinor: number): string =>
  (amountMinor / 10 ** CURRENCY_MINOR_DIGITS).toFixed(CURRENCY_MINOR_DIGITS);

/** How much of the agent's escalation reason a summary quotes. */
export const QUOTED_REASON_MAX = 300;

function quotedReason(oneLine: string): string {
  if (oneLine.length <= QUOTED_REASON_MAX) return oneLine;
  let cut = '';
  for (const character of oneLine) {
    if (cut.length + character.length >= QUOTED_REASON_MAX) break;
    cut += character;
  }
  return `${cut}…`;
}

/**
 * The stored reason on one line, cut to `QUOTED_REASON_MAX` UTF-16 units as the contract counts them,
 * never splitting a character. The sentence says that the agent wrote it and the server did not check it.
 */
function escalationSummary(reason: string): string {
  const quoted = quotedReason(reason.replace(/\s+/g, ' ').trim());
  return `Escalate this case. Reason proposed by the agent, not checked by the server: “${quoted}”`;
}

export function validateOffer(offer: StoredOffer, order: CaseOrder | null): Validation {
  if (!isSupported(offer)) return { ok: false, reason: 'unsupported_offer' };
  const invalid = { ok: false, reason: 'invalid_arguments' } as const;

  switch (offer.actionId) {
    case 'issueRefund': {
      const parsed = ACTION_ARGS.issueRefund.safeParse(offer.args);
      if (!parsed.success) return invalid;
      const args = parsed.data;
      if (order === null || order.orderRef !== args.orderId) {
        return { ok: false, reason: 'unknown_target' };
      }
      if (args.currency !== order.currency) return { ok: false, reason: 'currency_mismatch' };
      if (args.amountMinor > order.totalMinor) return { ok: false, reason: 'exceeds_refundable' };
      const summary = `Refund ${formatMinor(args.amountMinor)} ${args.currency} on order ${order.orderRef}`;
      return { ok: true, action: { actionId: 'issueRefund', args, summary } };
    }
    case 'sendReply': {
      const parsed = ACTION_ARGS.sendReply.safeParse(offer.args);
      if (!parsed.success) return invalid;
      const summary = `Send this reply to the customer by ${offer.channel === 'chat' ? 'chat' : 'email'}`;
      return { ok: true, action: { actionId: 'sendReply', args: parsed.data, summary } };
    }
    case 'escalateCase': {
      const parsed = ACTION_ARGS.escalateCase.safeParse(offer.args);
      if (!parsed.success) return invalid;
      return {
        ok: true,
        action: {
          actionId: 'escalateCase',
          args: parsed.data,
          summary: escalationSummary(parsed.data.reason),
        },
      };
    }
    case 'addNote': {
      const parsed = ACTION_ARGS.addNote.safeParse(offer.args);
      if (!parsed.success) return invalid;
      return {
        ok: true,
        action: { actionId: 'addNote', args: parsed.data, summary: 'Add this note to the case' },
      };
    }
  }
}
