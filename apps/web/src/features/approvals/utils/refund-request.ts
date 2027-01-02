import { ACTION_ARGS, type ActionRecord, type CurrencyCode } from '@caselens/contracts';

export interface RefundRequest {
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

/** The order and the amount the server stored for a refund, or null for any other action. */
export function parseRefundRequest(record: ActionRecord): RefundRequest | null {
  if (record.actionId !== 'issueRefund') return null;
  const args = ACTION_ARGS.issueRefund.safeParse(record.args);
  if (!args.success) return null;
  const { orderId, amountMinor, currency } = args.data;
  return { orderId, amountMinor, currency };
}
