import { randomUUID } from 'node:crypto';

import { catalog } from '@caselens/catalog';
import { SCHEMA_VERSION, type JsonObject } from '@caselens/contracts';
import { BUSINESS_DATA, type FixtureBusinessData } from '@caselens/fixtures';

import type { ActionExecution, ActionExecutorPort, ExecutionOutcome } from '../features/actions';
import type { AgentBed } from './agent-support';
import type { Api } from './api-support';
import type { Tenant } from './integration';

export const SURFACE_ID = 'case-view';

export const HARBOR = BUSINESS_DATA['harbor-goods'] as FixtureBusinessData;
export const HG_1002_ORDER = 'ORD-91C0D4';

/** A copy of the HG-1002 order (5700 in all) under another reference, so tests don't share sums. */
export const orderLike = (orderRef: string, unitPriceMinor = 5200) => {
  const template = HARBOR.orders.find((order) => order.orderRef === HG_1002_ORDER);
  if (!template) throw new Error('HG-1002 order missing from the fixtures');
  return {
    ...template,
    orderRef,
    items: template.items.map((item) => ({ ...item, unitPriceMinor })),
  };
};

export interface Card {
  readonly type: 'ApprovalCard' | 'DraftEditor' | 'Form';
  readonly props: JsonObject;
}

export const refundCard = (
  amountMinor: number,
  orderId = 'ORD-91C0D4',
  currency = 'USD',
): Card => ({
  type: 'ApprovalCard',
  props: {
    title: 'Refund the order',
    rationale: 'The item arrived damaged.',
    action: { actionId: 'issueRefund', args: { orderId, amountMinor, currency } },
  },
});

export const draftCard = (channel: string, actionId: string, body: string): Card => ({
  type: 'DraftEditor',
  props: { title: 'Draft', channel, action: { actionId, args: { body } } },
});

export const formCard = (): Card => ({
  type: 'Form',
  props: {
    title: 'Missing facts',
    statePath: '/answers',
    fields: [{ kind: 'text', name: 'note', label: 'What happened?', required: true }],
  },
});

/** An agent-routed interaction with a fresh client event id. */
export const interactionBody = (
  elementId: string,
  event: string,
  payload: JsonObject,
  rev: number,
  route = 'agent',
) => ({
  surfaceId: SURFACE_ID,
  rev,
  elementId,
  event,
  route,
  payload,
  clientEventId: randomUUID(),
});

/** Publishes a surface whose root lists `cards` by element id, and returns its revision. */
export async function publishOffers(
  api: Api,
  organizationId: string,
  sessionId: string,
  cards: Readonly<Record<string, Card>>,
): Promise<number> {
  const result = await api.runtime.surfaces.publishSurface(
    { organizationId, sessionId },
    {
      schemaVersion: SCHEMA_VERSION,
      catalogVersion: catalog.version,
      surfaceId: SURFACE_ID,
      rev: 0,
      root: 'root',
      elements: {
        root: { id: 'root', type: 'Stack', props: {}, children: Object.keys(cards) },
        ...Object.fromEntries(Object.entries(cards).map(([id, card]) => [id, { id, ...card }])),
      },
      state: {},
    },
    'agent',
  );
  if (!result.ok) throw new Error(`surface rejected: ${JSON.stringify(result.issues)}`);
  return result.rev;
}

export interface OfferSession {
  readonly caseId: string;
  readonly sessionId: string;
  readonly rev: number;
}

export async function offerSession(
  bed: AgentBed,
  api: Api,
  base: string,
  cards: Readonly<Record<string, Card>>,
  tenant: Tenant = bed.tenant,
): Promise<OfferSession> {
  const { caseId, sessionId } = await bed.newCase(base, tenant);
  const rev = await publishOffers(api, tenant.organizationId, sessionId, cards);
  return { caseId, sessionId, rev };
}

export const actionBody = (elementId: string, card: Card, surfaceRev: number) => ({
  idempotencyKey: randomUUID(),
  surfaceId: SURFACE_ID,
  elementId,
  args: (card.props.action as { args: JsonObject }).args,
  surfaceRev,
});

const done = (execution: ActionExecution): Promise<ExecutionOutcome> =>
  Promise.resolve({ outcome: 'done', result: { reference: execution.idempotencyKey } });

/** An executor port that records every call and answers as the test last told it to. */
export function scriptedExecutor() {
  const calls: ActionExecution[] = [];
  let answer = done;
  const port: ActionExecutorPort = {
    execute(execution) {
      calls.push(execution);
      return answer(execution);
    },
  };
  return {
    calls,
    port,
    answerWith(next: (execution: ActionExecution) => Promise<ExecutionOutcome>) {
      answer = next;
    },
    reset() {
      answer = done;
    },
  };
}
