import type { ActionId, DenialReason } from '@caselens/contracts';

export const ACTION_LABELS: Readonly<Record<ActionId, string>> = {
  issueRefund: 'Refund',
  sendReply: 'Reply to the customer',
  escalateCase: 'Escalation',
  addNote: 'Internal note',
};

export const DENIAL_WORDS: Readonly<Record<DenialReason, string>> = {
  invalid_arguments: 'the proposed values are not valid',
  unsupported_offer: 'this card may not offer this action',
  unknown_target: 'the order or customer of this case could not be found',
  currency_mismatch: 'the currency does not match the order',
  exceeds_refundable: 'the amount is more than can still be refunded on this order',
  exceeds_every_limit: 'the amount is above every approval limit',
  requester_not_authorized: 'the requester may no longer do this',
};
