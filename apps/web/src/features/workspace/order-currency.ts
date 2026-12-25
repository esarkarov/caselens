import {
  ACTION_ARGS,
  type ActionId,
  type CurrencyCode,
  type JsonObject,
  type SessionActionsResponse,
} from '@caselens/contracts';

function refundCurrency(item: {
  readonly actionId: ActionId;
  readonly args: JsonObject;
}): CurrencyCode | null {
  if (item.actionId !== 'issueRefund') return null;
  const args = ACTION_ARGS.issueRefund.safeParse(item.args);
  return args.success ? args.data.currency : null;
}

/**
 * The currency of the case's order, once the server has compared it with a refund's: for an offer
 * it would accept and for a request it did not deny. The case itself carries no currency.
 */
export function orderCurrency(actions: SessionActionsResponse | undefined): CurrencyCode | null {
  if (actions === undefined) return null;
  const compared = [
    ...actions.offers.filter((offer) => offer.blocked === null),
    ...actions.actions.filter((record) => record.status !== 'denied'),
  ];
  for (const item of compared) {
    const currency = refundCurrency(item);
    if (currency !== null) return currency;
  }
  return null;
}
