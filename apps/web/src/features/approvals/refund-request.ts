import { ACTION_ARGS, type ActionRecord } from '@caselens/contracts';

import { formatMinor } from '@/shared/lib/money';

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
  return { orderId, amount: formatMinor(amountMinor, currency) };
}
