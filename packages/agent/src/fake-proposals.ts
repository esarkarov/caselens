import { JsonObject, type CaseSummary, type JsonValue } from '@caselens/contracts';
import { z } from 'zod';

import {
  buildCaseView,
  dateInWords,
  toSurface,
  type CaseView,
  type FakeDatasets,
} from './fake-surface';
import type { DataBlock } from './runner';

/** The scripted proposals of the fake agent, one per journey. */
export const PROPOSAL_SCENARIOS = [
  'propose-refund',
  'propose-full-refund',
  'escalate',
  'missing-facts',
] as const;
export type ProposalScenario = (typeof PROPOSAL_SCENARIOS)[number];

export const isProposalScenario = (scenario: string): scenario is ProposalScenario =>
  PROPOSAL_SCENARIOS.some((candidate) => candidate === scenario);

/** What the server says the reviewer did, read as data: shape-checked, never obeyed. */
const ReviewerInput = z.object({
  elementId: z.string(),
  component: z.string(),
  event: z.string(),
  values: JsonObject,
});
type ReviewerInput = z.infer<typeof ReviewerInput>;

export function readInteraction(blocks: readonly DataBlock[]): ReviewerInput | null {
  const block = blocks.find((candidate) => candidate.name === 'interaction');
  if (block === undefined) return null;
  try {
    const parsed = ReviewerInput.safeParse(JSON.parse(block.data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const str = (value: JsonValue | undefined): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

const money = (amountMinor: number, currency: string): string =>
  `${(amountMinor / 100).toFixed(2)} ${currency}`;

const firstRow = (datasets: FakeDatasets, tool: Parameters<FakeDatasets['get']>[0]) =>
  datasets.get(tool)?.preview[0];

interface OrderFacts {
  readonly orderRef: string;
  readonly currency: string;
  readonly shippingFeeMinor: number;
  readonly totalMinor: number;
  readonly promisedBy: string | undefined;
  readonly deliveredAt: string | undefined;
}

function orderFacts(datasets: FakeDatasets): OrderFacts | null {
  const order = firstRow(datasets, 'getOrder');
  const orderRef = str(order?.orderRef);
  const currency = str(order?.currency);
  const fee = order?.shippingFeeMinor;
  if (orderRef === undefined || currency === undefined || typeof fee !== 'number') return null;
  const items = Array.isArray(order?.items) ? order.items : [];
  const itemsMinor = items.reduce<number>((sum, item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return sum;
    const { quantity, unitPriceMinor } = item;
    return typeof quantity === 'number' && typeof unitPriceMinor === 'number'
      ? sum + quantity * unitPriceMinor
      : sum;
  }, 0);
  return {
    orderRef,
    currency,
    shippingFeeMinor: fee,
    totalMinor: itemsMinor + fee,
    promisedBy: str(order?.promisedBy),
    deliveredAt: str(order?.deliveredAt),
  };
}

const firstName = (datasets: FakeDatasets): string => {
  const name = str(firstRow(datasets, 'getCase')?.customerName);
  return name?.split(' ')[0] ?? 'there';
};

const clauseKey = (datasets: FakeDatasets): string | undefined =>
  str(firstRow(datasets, 'searchPolicy')?.clauseKey);

const text = (id: string, value: string): JsonObject => ({
  id,
  type: 'Text',
  props: { text: value },
});

function replyDraft(body: string, revision: ReviewerInput | null): JsonObject {
  const edited =
    revision?.elementId === 'reply' && revision.event === 'revise'
      ? str(revision.values.body)
      : undefined;
  return {
    id: 'reply',
    type: 'DraftEditor',
    props: {
      title: 'Reply to the customer',
      channel: 'email',
      action: { actionId: 'sendReply', args: { body: (edited ?? body).slice(0, 4000) } },
    },
  };
}

/** The fake's case view with more elements appended under the root, in order. */
function extend(view: CaseView, added: readonly JsonObject[]): JsonObject {
  const elements = { ...view.elements };
  const children = [...view.children];
  for (const element of added) {
    const { id } = element;
    if (typeof id !== 'string') continue;
    elements[id] = element;
    if (!children.includes(id)) children.push(id);
  }
  return toSurface({ children, elements });
}

function refundSurface(
  summary: CaseSummary,
  datasets: FakeDatasets,
  input: ReviewerInput | null,
  amount: 'shipping' | 'total',
): JsonObject {
  const view = buildCaseView(summary, datasets);
  const order = orderFacts(datasets);
  const clause = clauseKey(datasets);
  if (order === null || clause === undefined) return toSurface(view);
  const amountMinor = amount === 'shipping' ? order.shippingFeeMinor : order.totalMinor;
  const what = amount === 'shipping' ? 'the shipping fee' : 'the full order';
  const body = `Hello ${firstName(datasets)}, thank you for your patience with order ${order.orderRef}. We are sorry it did not arrive as promised. We are refunding ${what}, ${money(amountMinor, order.currency)}, to your original payment method.`;
  return extend(view, [
    {
      id: 'refund',
      type: 'ApprovalCard',
      props: {
        title: amount === 'shipping' ? 'Refund the shipping fee' : 'Refund the full order',
        rationale: `Policy ${clause} may apply to this case. The amount is ${what} of order ${order.orderRef}, as read from the order.`,
        action: {
          actionId: 'issueRefund',
          args: { orderId: order.orderRef, amountMinor, currency: order.currency },
        },
      },
    },
    replyDraft(body, input),
  ]);
}

/** Account access: escalate, never refund, and keep security details out of the reply. */
function escalationSurface(
  summary: CaseSummary,
  datasets: FakeDatasets,
  input: ReviewerInput | null,
): JsonObject {
  const clause = clauseKey(datasets) ?? 'the security policy';
  const flagged = datasets
    .get('getCustomerHistory')
    ?.preview.some((row) => row.kind === 'security');
  const finding = flagged
    ? `The customer history holds a security flag on this account. Under ${clause}, escalate to tier 2 and issue no refund.`
    : `No security flag was found in the history. Under ${clause}, escalate before anything else.`;
  const body = `Hello ${firstName(datasets)}, thank you for telling us you cannot sign in. We have passed your request to our account specialists, who will contact you to restore access. For your security we cannot discuss account details by email.`;
  return extend(buildCaseView(summary, datasets), [
    text('summary', finding),
    {
      id: 'escalation',
      type: 'ApprovalCard',
      props: {
        title: 'Escalate to tier 2',
        rationale: `Policy ${clause} may apply to this case: an account with a security flag is escalated, and no refund is issued.`,
        action: {
          actionId: 'escalateCase',
          args: { reason: `Account access case with a security flag; policy ${clause}.` },
        },
      },
    },
    replyDraft(body, input),
  ]);
}

const FACTS_FORM: JsonObject = {
  id: 'facts',
  type: 'Form',
  props: {
    title: 'Missing facts',
    description: 'The case names no order. Ask the customer, then enter what they said.',
    statePath: '/facts',
    fields: [
      { kind: 'text', name: 'orderNumber', label: 'Order number', required: true, maxLength: 32 },
      { kind: 'date', name: 'purchaseDate', label: 'Purchase date' },
    ],
    submitLabel: 'Send to the agent',
  },
};

/** Missing facts: a form first; after a submit, the same surface re-planned from its values. */
function missingFactsSurface(
  summary: CaseSummary,
  datasets: FakeDatasets,
  input: ReviewerInput | null,
): JsonObject {
  const view = buildCaseView(summary, datasets);
  const submitted = input?.component === 'Form' && input.event === 'submit' ? input.values : null;
  const orderNumber = str(submitted?.orderNumber)?.slice(0, 32);
  if (submitted === null || orderNumber === undefined) return extend(view, [FACTS_FORM]);
  const purchaseDate = str(submitted.purchaseDate);
  const bought = purchaseDate === undefined ? '' : `, bought on ${dateInWords(purchaseDate)}`;
  return extend(view, [
    text(
      'summary',
      `The reviewer gave order number ${orderNumber}. It is not linked to this case yet, so no refund can be proposed. Record it in a note and link the order before deciding.`,
    ),
    {
      id: 'provided',
      type: 'KeyValueList',
      props: {
        title: 'Provided by the reviewer',
        items: [
          { label: 'Order number', value: { kind: 'text', text: orderNumber } },
          ...(purchaseDate === undefined
            ? []
            : [{ label: 'Purchase date', value: { kind: 'date', value: purchaseDate } }]),
        ],
      },
    },
    {
      id: 'note',
      type: 'DraftEditor',
      props: {
        title: 'Internal note',
        channel: 'note',
        action: {
          actionId: 'addNote',
          args: {
            body: `The customer named order ${orderNumber}${bought}. Link it to this case before deciding on a refund.`,
          },
        },
      },
    },
  ]);
}

export function buildProposalSurface(
  scenario: ProposalScenario,
  summary: CaseSummary,
  datasets: FakeDatasets,
  blocks: readonly DataBlock[],
): JsonObject {
  const input = readInteraction(blocks);
  switch (scenario) {
    case 'propose-refund':
      return refundSurface(summary, datasets, input, 'shipping');
    case 'propose-full-refund':
      return refundSurface(summary, datasets, input, 'total');
    case 'escalate':
      return escalationSurface(summary, datasets, input);
    case 'missing-facts':
      return missingFactsSurface(summary, datasets, input);
  }
}
