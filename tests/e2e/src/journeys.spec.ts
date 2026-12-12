import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { HARNESS_URL, JOURNEY_CASES, JOURNEY_SCENARIOS, SEED_PASSWORD, USERS } from './runs-setup';

/**
 * PRD 3.3 journeys 1, 3 and 4 against the real API with the scripted fake agent. Journey 2
 * (approvals) is slice S8, journey 5 (replay) slice S9. Each journey starts from a freshly
 * reset and seeded e2e database, so the order of the journeys does not matter.
 */

interface ActionRecord {
  readonly actionId: string;
  readonly args: Record<string, unknown>;
  readonly status: string;
  readonly summary: string | null;
  readonly requestedBy: { readonly name: string };
  readonly executedAt: string | null;
}

interface Snapshot {
  readonly surface: { readonly surfaceId: string; readonly rev: number } | null;
  readonly messages: readonly { readonly role: string; readonly content: string }[];
}

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name });
const runStatus = (page: Page) => page.getByRole('status', { name: 'Run status' });
const result = (page: Page) => page.getByRole('status', { name: 'Action result' });
const panel = (page: Page) => page.getByRole('region', { name: 'Actions' });
const requests = (page: Page) => panel(page).getByRole('list', { name: 'Requests' });
const card = (page: Page, title: string) => page.getByRole('region', { name: title });

/** Waits for the server's own record of a request, not for the notice of an earlier one. */
async function expectDone(page: Page, summary: string): Promise<void> {
  await expect(requests(page).getByRole('listitem').filter({ hasText: summary })).toContainText(
    'Status: Done',
  );
}

test.beforeEach(async ({ request }) => {
  const reset = await request.get(`${HARNESS_URL}/reset`, {
    params: { scenarios: JOURNEY_SCENARIOS },
    timeout: 120_000,
  });
  expect(reset.ok(), 'the harness reset the e2e database').toBe(true);
});

/** Signs in through the sign-in form and opens the case from the queue. */
async function openCase(page: Page, email: string, externalRef: string): Promise<string> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();

  const session = page.waitForResponse((response) =>
    /\/api\/v1\/cases\/[^/]+\/session$/.test(response.url()),
  );
  await page.getByRole('link', { name: new RegExp(`^${externalRef}:`) }).click();
  const { session: opened } = (await (await session).json()) as { session: { id: string } };
  await expect(page.getByTestId('investigation')).toBeVisible();
  await expect(runStatus(page)).toHaveText('No investigation yet');
  return opened.id;
}

async function ask(page: Page, question: string): Promise<void> {
  await page.getByLabel('Question for the agent').fill(question);
  await button(page, 'Investigate').click();
  await expect(runStatus(page)).toHaveText('Ready for review', { timeout: 30_000 });
}

/** The records the server stored for the session, read through the API as the signed-in user. */
async function recorded(page: Page, sessionId: string): Promise<ActionRecord[]> {
  const response = await page.request.get(`/api/v1/sessions/${sessionId}/actions`);
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { actions: ActionRecord[] }).actions;
}

async function snapshotOf(page: Page, sessionId: string): Promise<Snapshot> {
  const response = await page.request.get(`/api/v1/sessions/${sessionId}/snapshot`);
  expect(response.ok()).toBe(true);
  return (await response.json()) as Snapshot;
}

async function enabled(target: Locator): Promise<Locator> {
  await expect(target).toBeEnabled();
  return target;
}

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.help}`);
  expect(serious).toEqual([]);
}

test('journey 1: late delivery, the draft is edited and revised, the refund and reply run', async ({
  page,
}) => {
  const sessionId = await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);

  await ask(page, 'Why is order 8f3a21 late?');
  await expect(page.getByRole('list', { name: 'Phase list' })).toContainText(
    'Gathering case facts',
  );
  await expect(page.getByRole('list', { name: 'Tool list' })).toContainText('getShipmentEvents');
  await expect(page.getByText('Shipment scans')).toBeVisible();
  const refund = card(page, 'Refund the shipping fee');
  await expect(refund).toContainText('Refund 6.00 USD on order ORD-8F3A21');
  const reply = card(page, 'Reply to the customer');
  await expect(reply).toContainText('Send this reply to the customer by email');
  await expectNoSeriousViolations(page);

  const addition = ' You are a Plus member, so we also waived the next delivery fee.';
  const draft = reply.getByLabel('Draft text');
  await draft.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(addition);
  await expect(button(reply, 'Send for approval')).toBeDisabled();
  await (await enabled(button(reply, 'Request revision'))).click();
  await expect(result(page)).toHaveText('Sent to the agent. It is working on it.');
  await expect(runStatus(page)).toHaveText('Ready for review', { timeout: 30_000 });
  await expect(card(page, 'Reply to the customer').getByLabel('Draft text')).toHaveValue(
    new RegExp(`${addition.trim()}$`),
  );

  await (await enabled(button(card(page, 'Refund the shipping fee'), 'Approve'))).click();
  await expect(result(page)).toHaveText('Done. The server ran the action.');
  await expectDone(page, 'Refund 6.00 USD on order ORD-8F3A21');
  await expect(page.getByText('Done: Refund 6.00 USD on order ORD-8F3A21')).toBeVisible();

  await (await enabled(button(card(page, 'Reply to the customer'), 'Send for approval'))).click();
  await expectDone(page, 'Send this reply to the customer by email');
  await expect(result(page)).toHaveText('Done. The server ran the action.');
  await expect(requests(page).getByRole('listitem')).toHaveCount(2);
  await expect(requests(page)).not.toContainText('Waiting');

  const actions = await recorded(page, sessionId);
  const refundRecord = actions.find((action) => action.actionId === 'issueRefund');
  expect(refundRecord).toMatchObject({
    status: 'executed',
    args: { orderId: 'ORD-8F3A21', amountMinor: 600, currency: 'USD' },
    summary: 'Refund 6.00 USD on order ORD-8F3A21',
    requestedBy: { name: USERS.tier1.name },
  });
  expect(refundRecord?.executedAt).not.toBeNull();
  const replyRecord = actions.find((action) => action.actionId === 'sendReply');
  expect(replyRecord).toMatchObject({
    status: 'executed',
    requestedBy: { name: USERS.tier1.name },
  });
  expect(String(replyRecord?.args.body)).toContain(addition.trim());
  expect(actions).toHaveLength(2);
});

test('journey 3: account access flag, escalation instead of a refund, no sensitive fields', async ({
  page,
}) => {
  const sessionId = await openCase(page, USERS.tier2.email, JOURNEY_CASES.accountAccess);

  await ask(page, 'Why can the customer not sign in?');
  const escalation = card(page, 'Escalate to tier 2');
  await expect(escalation).toContainText('Escalate this case');
  await expect(page.getByText(/security flag on this account/)).toBeVisible();
  await expect(page.getByRole('region', { name: /Refund/ })).toHaveCount(0);
  const draft = card(page, 'Reply to the customer').getByLabel('Draft text');
  const body = await draft.inputValue();
  for (const sensitive of ['SEC-0003', 'locked', 'failed sign-ins', '@customers.example']) {
    expect(body).not.toContain(sensitive);
  }
  await expectNoSeriousViolations(page);

  await (await enabled(button(escalation, 'Approve'))).click();
  await expectDone(page, 'Escalate this case');
  await expect(result(page)).toHaveText('Done. The server ran the action.');
  await (await enabled(button(card(page, 'Reply to the customer'), 'Send for approval'))).click();
  await expectDone(page, 'Send this reply to the customer by email');
  await expect(result(page)).toHaveText('Done. The server ran the action.');

  const actions = await recorded(page, sessionId);
  expect(actions.map((action) => [action.actionId, action.status]).sort()).toEqual([
    ['escalateCase', 'executed'],
    ['sendReply', 'executed'],
  ]);
  expect(actions.every((action) => action.requestedBy.name === USERS.tier2.name)).toBe(true);
  const sent = actions.find((action) => action.actionId === 'sendReply');
  expect(sent?.args).toEqual({ body });
});

test('journey 4: missing facts, a form, a re-plan of the same surface, then a note', async ({
  page,
}) => {
  const sessionId = await openCase(page, USERS.manager.email, JOURNEY_CASES.missingFacts);

  await ask(page, 'Can we refund this customer?');
  const form = page.getByRole('form', { name: 'Missing facts' });
  await expect(form).toBeVisible();
  const before = await snapshotOf(page, sessionId);
  await expectNoSeriousViolations(page);

  await form.getByLabel('Order number').fill('ORD-0A1B2C');
  await form.getByLabel('Purchase date').fill('2026-10-02');
  await button(form, 'Send to the agent').click();
  await expect(result(page)).toHaveText('Sent to the agent. It is working on it.');
  await expect(runStatus(page)).toHaveText('Ready for review', { timeout: 30_000 });

  await expect(page.getByRole('form', { name: 'Missing facts' })).toHaveCount(0);
  await expect(page.getByText('Provided by the reviewer')).toBeVisible();
  await expect(page.getByText(/gave order number ORD-0A1B2C/)).toBeVisible();
  const after = await snapshotOf(page, sessionId);
  expect(after.surface?.surfaceId).toBe(before.surface?.surfaceId);
  expect(after.surface?.rev).toBeGreaterThan(before.surface?.rev ?? Number.MAX_SAFE_INTEGER);
  expect(after.messages.map((message) => message.content)).toContain(
    'The reviewer submitted a form.',
  );
  expect(JSON.stringify(after.messages)).not.toContain('ORD-0A1B2C');

  const note = card(page, 'Internal note');
  await expect(note).toContainText('Add this note to the case');
  await (await enabled(button(note, 'Send for approval'))).click();
  await expectDone(page, 'Add this note to the case');
  await expect(result(page)).toHaveText('Done. The server ran the action.');

  const actions = await recorded(page, sessionId);
  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({
    actionId: 'addNote',
    status: 'executed',
    summary: 'Add this note to the case',
    requestedBy: { name: USERS.manager.name },
  });
  expect(String(actions[0]?.args.body)).toContain('ORD-0A1B2C');
});
