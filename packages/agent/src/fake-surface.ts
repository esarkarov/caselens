import type {
  CaseSummary,
  JsonObject,
  JsonValue,
  ReadToolName,
  ReadToolResult,
} from '@caselens/contracts';

export type FakeDatasets = ReadonlyMap<ReadToolName, ReadToolResult>;

const FAKE_SURFACE_ID = 'case-view';
const CATALOG_VERSION = '2026.12';
const CURRENCIES: readonly string[] = ['USD', 'EUR', 'GBP'];

const clip = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

const str = (value: JsonValue | undefined): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

const firstRow = (datasets: FakeDatasets, tool: ReadToolName): JsonObject | undefined =>
  datasets.get(tool)?.preview[0];

const humanize = (value: string): string => {
  const spaced = value.replaceAll('_', ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const LONG_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "20 November 2026", as the prompt asks of a model; anything but a real day stays as it is. */
export function dateInWords(value: string): string {
  const date = new Date(value);
  const isDay = !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  return isDay ? LONG_DATE.format(date) : value;
}

export function describeFindings(summary: CaseSummary, datasets: FakeDatasets): string {
  const order = firstRow(datasets, 'getOrder');
  const promised = str(order?.promisedBy);
  const delivered = str(order?.deliveredAt);
  const scans = datasets.get('getShipmentEvents')?.rowCount ?? 0;
  const clause = firstRow(datasets, 'searchPolicy');
  const clauseKey = str(clause?.clauseKey);
  const citation = clauseKey === undefined ? '' : ` Policy ${clauseKey} may apply.`;

  if (summary.orderRef === null || order === undefined) {
    return `There is not enough evidence to decide: no order could be identified for this case.${citation}`;
  }
  if (promised !== undefined && delivered !== undefined) {
    const late = order.calendarDaysLate;
    if (typeof late === 'number') {
      return `Order ${summary.orderRef} was promised for ${dateInWords(promised)} and delivered on ${dateInWords(delivered)}, ${String(late)} calendar days late, across ${String(scans)} carrier scans.${citation}`;
    }
  }
  return `Order ${summary.orderRef} has ${String(scans)} carrier scans on record.${citation}`;
}

export interface CaseView {
  readonly children: string[];
  readonly elements: Record<string, JsonObject>;
}

/** The fake's case view as root children and elements, before the root and envelope. */
export function buildCaseView(summary: CaseSummary, datasets: FakeDatasets): CaseView {
  const order = firstRow(datasets, 'getOrder');
  const orderDatasetId = order === undefined ? undefined : datasets.get('getOrder')?.datasetId;
  const shipments = datasets.get('getShipmentEvents');
  const history = datasets.get('getCustomerHistory');
  const clauseId = str(firstRow(datasets, 'searchPolicy')?.clauseId);
  const headline = describeFindings(summary, datasets);

  const facts: JsonObject[] = [
    { label: 'Customer', value: { kind: 'text', text: summary.customerRef } },
  ];
  if (order !== undefined) {
    const promised = str(order.promisedBy);
    const delivered = str(order.deliveredAt);
    const carrier = str(order.carrier);
    const fee = order.shippingFeeMinor;
    const currency = str(order.currency);
    if (promised !== undefined)
      facts.push({ label: 'Promised', value: { kind: 'date', value: promised } });
    if (delivered !== undefined)
      facts.push({ label: 'Delivered', value: { kind: 'date', value: delivered } });
    if (carrier !== undefined)
      facts.push({ label: 'Carrier', value: { kind: 'text', text: carrier } });
    if (typeof fee === 'number' && currency !== undefined && CURRENCIES.includes(currency)) {
      facts.push({ label: 'Shipping fee', value: { kind: 'money', amountMinor: fee, currency } });
    }
  }

  const children = ['heading', 'type', 'summary', 'facts'];
  const elements: Record<string, JsonObject> = {
    heading: {
      id: 'heading',
      type: 'Heading',
      props: { text: clip(`Case ${summary.externalRef}: ${summary.subject}`, 200) },
    },
    type: { id: 'type', type: 'Badge', props: { label: humanize(summary.type), tone: 'info' } },
    summary: { id: 'summary', type: 'Text', props: { text: clip(headline, 2000) } },
    facts: { id: 'facts', type: 'KeyValueList', props: { title: 'Case facts', items: facts } },
  };

  if (shipments !== undefined && shipments.rowCount > 0) {
    children.push('shipments');
    elements.shipments = {
      id: 'shipments',
      type: 'Timeline',
      props: {
        datasetId: shipments.datasetId,
        caption: 'Shipment scans',
        timeField: 'at',
        titleField: 'status',
        detailField: 'location',
        ...(orderDatasetId === undefined ? {} : { orderDatasetId }),
      },
    };
  }
  if (orderDatasetId !== undefined && typeof order?.weekdaysLate === 'number') {
    children.push('weekdays');
    elements.weekdays = { id: 'weekdays', type: 'WeekdayCount', props: { orderDatasetId } };
  }
  if (clauseId !== undefined) {
    children.push('policy');
    elements.policy = {
      id: 'policy',
      type: 'PolicyCitation',
      props: { clauseId, note: 'Cited from the active policy.' },
    };
  }
  if (history !== undefined && history.rowCount > 0) {
    children.push('history');
    elements.history = {
      id: 'history',
      type: 'DataTable',
      props: {
        datasetId: history.datasetId,
        caption: 'Customer history',
        columns: [
          { key: 'at', label: 'When', kind: 'datetime' },
          { key: 'kind', label: 'Kind' },
          { key: 'summary', label: 'Summary' },
        ],
      },
    };
  }
  return { children, elements };
}

export function toSurface({ children, elements }: CaseView): JsonObject {
  return {
    schemaVersion: 1,
    catalogVersion: CATALOG_VERSION,
    surfaceId: FAKE_SURFACE_ID,
    rev: 0,
    root: 'root',
    elements: { ...elements, root: { id: 'root', type: 'Stack', props: {}, children } },
    state: {},
  };
}

export const buildCaseSurface = (summary: CaseSummary, datasets: FakeDatasets): JsonObject =>
  toSurface(buildCaseView(summary, datasets));

export function buildInvalidSurface(valid: JsonObject): JsonObject {
  const elements = valid.elements as Record<string, JsonObject>;
  return {
    ...valid,
    elements: { ...elements, bad: { id: 'bad', type: 'NoSuchComponent', props: { text: 'x' } } },
  };
}
