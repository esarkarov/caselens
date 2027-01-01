import { createFakeRunner, type AgentPorts } from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import {
  PHASE_TOOLS,
  newId,
  type CaseSummary,
  type JsonObject,
  type ReadToolName,
  type Surface,
} from '@caselens/contracts';
import { BUSINESS_DATA, ORGANIZATIONS } from '@caselens/fixtures';
import { describe, expect, it } from 'vitest';

/**
 * Eval case for GA-4 and GA-5 (spec 10.1): LD-1 depends on business days that it does not define, so
 * the view of HG-1001 must show the server's weekdays by reference. Without `WeekdayCount` and
 * `Timeline.orderDatasetId` in the catalogue this case fails: the published view is refused.
 */
const ORGANIZATION = 'harbor-goods';
const CASE_REF = 'HG-1001';
/** Counted by the API (`apps/api/src/features/cases/order-delay.ts`), which this package may not import. */
const COUNTED = { calendarDaysLate: 10, weekdaysLate: 6 };

const policyClauses = ORGANIZATIONS.find(({ slug }) => slug === ORGANIZATION)?.policy.clauses ?? [];
const business = BUSINESS_DATA[ORGANIZATION];
const order = business?.orders.find(({ orderRef }) => orderRef === 'ORD-8F3A21');

const summary: CaseSummary = {
  id: newId('case'),
  externalRef: CASE_REF,
  type: 'late_delivery',
  status: 'open',
  subject: 'Why is order 8f3a21 late?',
  customerRef: 'CUS-0001',
  orderRef: 'ORD-8F3A21',
};

const table = (rows: readonly JsonObject[]) => Promise.resolve({ columns: [], rows: [...rows] });

async function publishedView(): Promise<{ view: Surface; stored: Map<ReadToolName, string> }> {
  if (order === undefined) throw new Error(`${CASE_REF} is not seeded`);
  const stored = new Map<ReadToolName, string>();
  const accepted: Surface[] = [];
  const { orderRef, promisedBy, deliveredAt, shippingFeeMinor, currency } = order;
  const ports: AgentPorts = {
    caseData: {
      getCase: () => table([{ externalRef: CASE_REF }]),
      getOrder: () =>
        table([{ orderRef, promisedBy, deliveredAt, shippingFeeMinor, currency, ...COUNTED }]),
      getShipmentEvents: () =>
        table(
          (business?.shipmentEvents ?? [])
            .filter((scan) => scan.orderRef === orderRef)
            .map(({ at, status, location }) => ({ at, status, location })),
        ),
      getCustomerHistory: () => table([]),
    },
    datasets: {
      store: ({ toolName, columns, rows }) => {
        const datasetId = newId('dataset');
        stored.set(toolName, datasetId);
        return Promise.resolve({ datasetId, rowCount: rows.length, columns, preview: rows });
      },
    },
    policy: {
      getActiveVersion: () => Promise.resolve({ id: newId('policyVersion') }),
      searchPolicy: () =>
        Promise.resolve(
          policyClauses
            .filter(({ clauseKey }) => clauseKey === 'LD-1')
            .map((clause) => ({ clauseId: newId('policyClause'), ...clause })),
        ),
    },
    surface: {
      getCurrent: () => Promise.resolve(null),
      publish: (surface) => {
        const result = catalog.validateSurface(surface);
        if (!result.ok) return Promise.resolve({ ok: false, issues: result.issues.slice(0, 20) });
        accepted.push(result.value);
        return Promise.resolve({ ok: true, rev: 0 });
      },
      patch: () => Promise.resolve({ ok: false, issues: [] }),
    },
  };
  const session = createFakeRunner({ scenario: 'propose-refund' }).createSession({
    caseSummary: summary,
    userMessage: 'Why is it late?',
    priorDatasets: [],
    ports,
    hooks: {
      onToolStarted: () => Promise.resolve({ allowed: true }),
      onToolFinished: () => Promise.resolve(),
      onText: () => Promise.resolve(),
      onStep: () => Promise.resolve(),
    },
    signal: new AbortController().signal,
  });
  for (const phase of ['gathering', 'analyzing', 'composing'] as const) {
    const limits = { maxSteps: 10, maxInputTokens: 200_000, maxOutputTokens: 10_000 };
    await session.runPhase({ phase, tools: PHASE_TOOLS[phase], limits });
  }
  const [view] = accepted;
  if (view === undefined) throw new Error('The catalogue refused the view');
  return { view, stored };
}

describe(`eval: ${CASE_REF} late delivery under a policy with undefined business days`, () => {
  it('cites a policy that says business days and does not define them', () => {
    const clause = policyClauses.find(({ clauseKey }) => clauseKey === 'LD-1');
    expect(clause?.text).toContain('business days');
    expect(clause?.text).not.toMatch(/holiday|weekday|Monday/i);
  });

  it('shows the weekdays and the promise by reference to the order that was read', async () => {
    const { view, stored } = await publishedView();
    const elements = Object.values(view.elements);
    const orderDatasetId = stored.get('getOrder');

    expect(
      elements.filter(({ type }) => type === 'WeekdayCount').map(({ props }) => props),
    ).toEqual([{ orderDatasetId }]);
    const [scans] = elements.filter(({ type }) => type === 'Timeline');
    expect(scans?.props).toMatchObject({
      datasetId: stored.get('getShipmentEvents'),
      orderDatasetId,
    });
  });

  it('calls no count business days', async () => {
    const { view } = await publishedView();
    expect(JSON.stringify(view)).not.toMatch(/\d+ (?:business|working) days/i);
  });
});
