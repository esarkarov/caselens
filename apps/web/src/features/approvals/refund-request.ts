import { ACTION_ARGS, type ActionRecord, type CurrencyCode } from '@caselens/contracts';

import { formatMinor } from '@/shared/utils/money';

export interface RefundRequest {
  readonly orderId: string;
  readonly amount: string;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

/** The order and the amount the server stored for a refund, or null for any other action. */
export function refundRequestOf(record: ActionRecord): RefundRequest | null {
  if (record.actionId !== 'issueRefund') return null;
  const args = ACTION_ARGS.issueRefund.safeParse(record.args);
  if (!args.success) return null;
  const { orderId, amountMinor, currency } = args.data;
  return { orderId, amountMinor, currency, amount: formatMinor(amountMinor, currency) };
}
