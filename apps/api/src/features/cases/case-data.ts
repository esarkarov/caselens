import type { CaseDataPort } from '@caselens/agent';
import type { CurrencyCode, DatasetColumn, JsonObject, TabularData } from '@caselens/contracts';
import type { Database } from '@caselens/db';
import type { FixtureBusinessData } from '@caselens/fixtures';

import { notFound } from '../../platform/errors';
import { orderDelay } from './order-delay';
import { createCasesRepository } from './repository';

export interface CaseDataSourceDeps {
  readonly data: Readonly<Record<string, FixtureBusinessData>>;
  resolveOrganizationSlug(organizationId: string): Promise<string | null>;
}

const columns = (...keys: string[]): DatasetColumn[] =>
  keys.map((key) => ({
    key,
    label: key.replace(/([A-Z])/g, ' $1').replace(/^./, (first) => first.toUpperCase()),
  }));

const CASE_COLUMNS = columns(
  'externalRef',
  'type',
  'status',
  'subject',
  'customerRef',
  'customerName',
  'orderRef',
  'customerMessage',
);
const ORDER_COLUMNS = columns(
  'orderRef',
  'status',
  'placedAt',
  'promisedBy',
  'deliveredAt',
  'carrier',
  'shippingFeeMinor',
  'currency',
  'items',
);
const SHIPMENT_COLUMNS = columns('at', 'status', 'location', 'note');
const HISTORY_COLUMNS = columns('at', 'kind', 'ref', 'summary');

const byTime = <T extends { at: string }>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => a.at.localeCompare(b.at));

/** What a refund is checked against: the order's total, shipping included, and its currency. */
export interface CaseOrder {
  readonly orderRef: string;
  readonly totalMinor: number;
  readonly currency: CurrencyCode;
}

export function createCaseDataSource(db: Database, deps: CaseDataSourceDeps) {
  const repository = createCasesRepository(db);

  return {
    async findOrder(organizationId: string, orderRef: string): Promise<CaseOrder | null> {
      const slug = await deps.resolveOrganizationSlug(organizationId);
      const order =
        slug === null ? undefined : deps.data[slug]?.orders.find((o) => o.orderRef === orderRef);
      if (!order) return null;
      const itemsMinor = order.items.reduce(
        (sum, item) => sum + item.quantity * item.unitPriceMinor,
        0,
      );
      return {
        orderRef: order.orderRef,
        totalMinor: itemsMinor + order.shippingFeeMinor,
        currency: order.currency,
      };
    },

    forCase(organizationId: string, caseId: string): CaseDataPort {
      const load = async () => {
        const row = await repository.findById(organizationId, caseId);
        if (!row) throw notFound('Case');
        const slug = await deps.resolveOrganizationSlug(organizationId);
        return { row, data: slug === null ? undefined : deps.data[slug] };
      };
      const table = (cols: DatasetColumn[], rows: JsonObject[]): TabularData => ({
        columns: cols,
        rows,
      });

      return {
        async getCase() {
          const { row, data } = await load();
          const person = data?.customers.find((c) => c.customerRef === row.customerRef);
          return table(CASE_COLUMNS, [
            {
              externalRef: row.externalRef,
              type: row.type,
              status: row.status,
              subject: row.subject,
              customerRef: row.customerRef,
              customerName: person?.name ?? null,
              orderRef: row.orderRef,
              customerMessage: data?.customerMessages[row.externalRef] ?? null,
            },
          ]);
        },

        async getOrder() {
          const { row, data } = await load();
          const order =
            row.orderRef === null
              ? undefined
              : data?.orders.find((o) => o.orderRef === row.orderRef);
          if (!order) return table(ORDER_COLUMNS, []);
          const delay = { ...orderDelay(order.promisedBy, order.deliveredAt) };
          return table(
            [...ORDER_COLUMNS, ...columns(...Object.keys(delay))],
            [
              {
                orderRef: order.orderRef,
                status: order.status,
                placedAt: order.placedAt,
                promisedBy: order.promisedBy,
                deliveredAt: order.deliveredAt,
                carrier: order.carrier,
                shippingFeeMinor: order.shippingFeeMinor,
                currency: order.currency,
                items: order.items.map((item) => ({ ...item })),
                ...delay,
              },
            ],
          );
        },

        async getShipmentEvents() {
          const { row, data } = await load();
          const events =
            row.orderRef === null
              ? []
              : (data?.shipmentEvents.filter((e) => e.orderRef === row.orderRef) ?? []);
          return table(
            SHIPMENT_COLUMNS,
            byTime(events).map(({ at, status, location, note }) => ({
              at,
              status,
              location,
              note,
            })),
          );
        },

        async getCustomerHistory() {
          const { row, data } = await load();
          const history = data?.history.filter((h) => h.customerRef === row.customerRef) ?? [];
          return table(
            HISTORY_COLUMNS,
            byTime(history).map(({ at, kind, ref, summary }) => ({ at, kind, ref, summary })),
          );
        },
      };
    },
  };
}

export type CaseDataSource = ReturnType<typeof createCaseDataSource>;
