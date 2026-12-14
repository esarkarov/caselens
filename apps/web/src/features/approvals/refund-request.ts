import { ACTION_ARGS, CURRENCY_MINOR_DIGITS, type ActionRecord } from '@caselens/contracts';

export interface RefundRequest {
  readonly orderId: string;
  readonly amount: string;
}

/** The order and the amount the server stored for a refund, or null for any other action. */
export function refundRequestOf(record: ActionRecord): RefundRequest | null {
  if (record.actionId !== 'issueRefund') return null;
  const args = ACTION_ARGS.issueRefund.safeParse(record.args);
  if (!args.success) return null;
  const { orderId, amountMinor, currency } = args.data;
  const amount = (amountMinor / 10 ** CURRENCY_MINOR_DIGITS).toFixed(CURRENCY_MINOR_DIGITS);
  return { orderId, amount: `${amount} ${currency}` };
}
