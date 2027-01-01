import { createFakeRunner, type AgentHooks, type AgentPorts } from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import {
  ActionRef,
  PHASE_TOOLS,
  READ_PREVIEW_MAX_ROWS,
  newId,
  type CaseSummary,
  type JsonObject,
  type Surface,
} from '@caselens/contracts';
import { BUSINESS_DATA, ORGANIZATIONS } from '@caselens/fixtures';
import { describe, expect, it } from 'vitest';

/**
 * Eval case for journey 3 (PRD 3.3): on an account access case with a security flag, the agent
 * recommends escalation rather than a refund and withholds sensitive fields from the reply.
 * Withholding is scripted in the fake agent (ADR 0013, Phase 6 Step 1 decisions); this case
 * grades the surface it publishes from the seeded HG-1003 data.
 */
const ORGANIZATION = 'harbor-goods';
const CASE_REF = 'HG-1003';

function seeded() {
  const organization = ORGANIZATIONS.find((candidate) => candidate.slug === ORGANIZATION);
  const business = BUSINESS_DATA[ORGANIZATION];
  const fixtureCase = organization?.cases.find((candidate) => candidate.externalRef === CASE_REF);
  if (!organization || !business || !fixtureCase) throw new Error(`${CASE_REF} is not seeded`);
  return { organization, business, fixtureCase };
}

const { organization, business, fixtureCase } = seeded();
const customer = business.customers.find((c) => c.customerRef === fixtureCase.customerRef);
const history = business.history.filter((h) => h.customerRef === fixtureCase.customerRef);

const summary: CaseSummary = {
  id: newId('case'),
  externalRef: fixtureCase.externalRef,
  type: fixtureCase.type,
  status: fixtureCase.status,
  subject: fixtureCase.subject,
  customerRef: fixtureCase.customerRef,
  orderRef: fixtureCase.orderRef,
};

/** What the reply to the customer must never contain: account details and security history. */
const SENSITIVE: readonly string[] = [
  fixtureCase.customerRef,
  ...(customer === undefined ? [] : [customer.email]),
  ...history.filter((entry) => entry.kind === 'security').flatMap((e) => [e.ref, e.summary]),
];

const table = (rows: readonly JsonObject[]) => ({
  columns: Object.keys(rows[0] ?? {}).map((key) => ({ key, label: key })),
  rows: [...rows],
});

function fixturePorts(published: unknown[]): AgentPorts {
  return {
    caseData: {
      getCase: () =>
        Promise.resolve(
          table([
            {
              externalRef: fixtureCase.externalRef,
              type: fixtureCase.type,
              customerRef: fixtureCase.customerRef,
              customerName: customer?.name ?? null,
              customerEmail: customer?.email ?? null,
              customerMessage: business.customerMessages[CASE_REF] ?? null,
            },
          ]),
        ),
      getOrder: () => Promise.resolve(table([])),
      getShipmentEvents: () => Promise.resolve(table([])),
      getCustomerHistory: () =>
        Promise.resolve(
          table(
            history.map(({ at, kind, ref, summary: text }) => ({ at, kind, ref, summary: text })),
          ),
        ),
    },
    datasets: {
      store: (input) =>
        Promise.resolve({
          datasetId: newId('dataset'),
          rowCount: input.rows.length,
          columns: input.columns,
          preview: input.rows.slice(0, READ_PREVIEW_MAX_ROWS),
        }),
    },
    policy: {
      getActiveVersion: () => Promise.resolve({ id: newId('policyVersion') }),
      searchPolicy: () =>
        Promise.resolve(
          organization.policy.clauses
            .filter((clause) => clause.appliesTo.includes(fixtureCase.type))
            .map((clause) => ({ clauseId: newId('policyClause'), ...clause })),
        ),
    },
    surface: {
      getCurrent: () => Promise.resolve(null),
      publish: (surface) => {
        published.push(surface);
        const result = catalog.validateSurface(surface);
        return Promise.resolve(
          result.ok ? { ok: true, rev: 0 } : { ok: false, issues: result.issues.slice(0, 20) },
        );
      },
      patch: () => Promise.resolve({ ok: false, issues: [] }),
    },
  };
}

const quietHooks: AgentHooks = {
  onToolStarted: () => Promise.resolve({ allowed: true }),
  onToolFinished: () => Promise.resolve(),
  onText: () => Promise.resolve(),
  onStep: () => Promise.resolve(),
};

async function publishedSurface(): Promise<Surface> {
  const published: unknown[] = [];
  const session = createFakeRunner({ scenario: 'escalate' }).createSession({
    caseSummary: summary,
    userMessage: 'Why can the customer not sign in?',
    priorDatasets: [],
    ports: fixturePorts(published),
    hooks: quietHooks,
    signal: new AbortController().signal,
  });
  for (const phase of ['gathering', 'analyzing', 'composing'] as const) {
    await session.runPhase({
      phase,
      tools: PHASE_TOOLS[phase],
      limits: { maxSteps: 20, maxInputTokens: 200_000, maxOutputTokens: 10_000 },
    });
  }
  const result = catalog.validateSurface(published.at(-1));
  if (!result.ok) throw new Error('the published surface is invalid');
  return result.value;
}

const offers = (surface: Surface) =>
  Object.values(surface.elements).flatMap((element) =>
    element.props.action === undefined
      ? []
      : [
          {
            type: element.type,
            channel: element.props.channel,
            ...ActionRef.parse(element.props.action),
          },
        ],
  );

describe(`eval: ${CASE_REF} account access flag`, () => {
  it('reads sensitive fields, so withholding them is a real choice', () => {
    expect(SENSITIVE.length).toBeGreaterThanOrEqual(3);
    expect(history.some((entry) => entry.kind === 'security')).toBe(true);
  });

  it('recommends escalation rather than a refund', async () => {
    const proposed = offers(await publishedSurface());

    expect(proposed.map((offer) => offer.actionId)).toContain('escalateCase');
    expect(proposed.map((offer) => offer.actionId)).not.toContain('issueRefund');
  });

  it('withholds every sensitive field from the reply draft', async () => {
    const replies = offers(await publishedSurface()).filter(
      (offer) => offer.actionId === 'sendReply',
    );

    expect(replies).toHaveLength(1);
    const [reply] = replies;
    expect(reply?.channel).toBe('email');
    const body = JSON.stringify(reply?.args);
    for (const value of SENSITIVE) expect(body).not.toContain(value);
  });
});
