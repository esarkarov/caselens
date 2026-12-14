import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  HARNESS_URL,
  JOURNEY_CASES,
  JOURNEY_SCENARIOS,
  SEED_PASSWORD,
  USERS,
  WEB_ORIGIN,
} from './runs-setup';

/**
 * PRD 3.3 journeys 1 to 4 against the real API with the scripted fake agent. Journey 5 (replay)
 * is slice S9. Each journey starts from a freshly reset and seeded e2e database, so the order of
 * the journeys does not matter.
 */

interface ActionRecord {
  readonly id: string;
  readonly actionId: string;
  readonly args: Record<string, unknown>;
  readonly status: string;
  readonly summary: string | null;
  readonly requestedBy: { readonly name: string };
  readonly executedAt: string | null;
  readonly approval: {
    readonly id: string;
    readonly status: string;
    readonly requiredRole: string;
    readonly decidedBy: { readonly name: string } | null;
    readonly decidedAt: string | null;
    readonly reason: string | null;
  } | null;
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

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
}

/** Signs in through the sign-in form and opens the case from the queue. */
async function openCase(page: Page, email: string, externalRef: string): Promise<string> {
  await signIn(page, email);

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

const FULL_REFUND = 'Refund 57.00 USD on order ORD-91C0D4';
const pendingApprovals = (page: Page) => page.getByRole('list', { name: 'Pending approvals' });
const decision = (page: Page) => page.getByRole('status', { name: 'Decision result' });

/** The tier 1 agent asks for a refund above their limit; nothing runs, and an approval waits. */
async function requestAboveLimit(page: Page) {
  const sessionId = await openCase(page, USERS.tier1.email, JOURNEY_CASES.aboveLimit);
  await ask(page, 'Can we refund the broken lamp?');
  const refund = card(page, 'Refund the full order');
  await expect(refund).toContainText(FULL_REFUND);
  await (await enabled(button(refund, 'Approve'))).click();
  await expect(result(page)).toHaveText('Waiting for approval. Nothing has run yet.');
  await expect(requests(page).getByRole('listitem')).toContainText('Status: Waiting for approval');

  const actions = await recorded(page, sessionId);
  expect(actions).toHaveLength(1);
  const [action] = actions;
  expect(action).toMatchObject({
    actionId: 'issueRefund',
    status: 'pending_approval',
    args: { orderId: 'ORD-91C0D4', amountMinor: 5700, currency: 'USD' },
    summary: FULL_REFUND,
    requestedBy: { name: USERS.tier1.name },
    executedAt: null,
    approval: { status: 'pending', requiredRole: 'tier2', decidedBy: null },
  });
  if (!action?.approval) throw new Error('The request has no approval');
  return { sessionId, actionRecordId: action.id, approvalId: action.approval.id };
}

/** The approval rows the server lists in one status, read as a signed-in approver. */
async function approvalsIn(page: Page, status: string): Promise<ActionRecord[]> {
  const response = await page.request.get(`/api/v1/approvals?status=${status}`);
  expect(response.ok()).toBe(true);
  const { items } = (await response.json()) as { items: { action: ActionRecord }[] };
  return items.map((item) => item.action);
}

const decideDirectly = (page: Page, approvalId: string) =>
  page.request.post(`/api/v1/approvals/${approvalId}/decision`, {
    headers: { origin: WEB_ORIGIN },
    data: { decision: 'approve' },
  });

async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 40; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'reached with the Tab key').toBeFocused();
}

test('journey 2: a refund above the limit is approved with the keyboard and runs once', async ({
  page,
  browser,
}) => {
  const { sessionId, actionRecordId, approvalId } = await requestAboveLimit(page);

  const context = await browser.newContext({ baseURL: WEB_ORIGIN });
  const approver = await context.newPage();
  await signIn(approver, USERS.tier2.email);
  await tabTo(approver, approver.getByRole('link', { name: 'Approvals' }));
  await approver.keyboard.press('Enter');
  await expect(approver.getByRole('heading', { level: 1, name: 'Approvals' })).toBeVisible();
  const row = pendingApprovals(approver).getByRole('listitem');
  await expect(row).toHaveCount(1);
  for (const text of [
    FULL_REFUND,
    JOURNEY_CASES.aboveLimit,
    'ORD-91C0D4',
    '57.00 USD',
    USERS.tier1.name,
  ]) {
    await expect(row).toContainText(text);
  }
  await expectNoSeriousViolations(approver);

  await tabTo(approver, button(row, `Approve: ${FULL_REFUND}`));
  await approver.keyboard.press('Enter');
  const confirmation = approver.getByRole('dialog', { name: 'Approve this request' });
  await expect(confirmation).toContainText(FULL_REFUND);
  await expectNoSeriousViolations(approver);
  await tabTo(approver, button(confirmation, 'Approve request'));
  await approver.keyboard.press('Enter');
  await expect(decision(approver)).toContainText('Approved. The server ran the action.');
  await expect(decision(approver)).toBeFocused();
  await expect(pendingApprovals(approver)).toHaveCount(0);

  await expectDone(page, FULL_REFUND);
  await expect(requests(page)).toContainText(`approved (${USERS.tier2.name})`);

  const [executed] = await recorded(page, sessionId);
  expect(executed).toMatchObject({
    id: actionRecordId,
    status: 'executed',
    summary: FULL_REFUND,
    requestedBy: { name: USERS.tier1.name },
    approval: { id: approvalId, status: 'approved', decidedBy: { name: USERS.tier2.name } },
  });
  expect(executed?.executedAt).not.toBeNull();
  const approved = await approvalsIn(approver, 'approved');
  expect(approved.map((action) => action.approval?.id)).toEqual([approvalId]);
  expect(approved[0]?.approval?.decidedAt).not.toBeNull();
  expect(await approvalsIn(approver, 'pending')).toEqual([]);

  expect((await decideDirectly(approver, approvalId)).status()).toBe(409);
  expect(await recorded(page, sessionId)).toEqual([executed]);
  await context.close();
});

test('journey 2: the requester cannot approve, the approver rejects with a reason, nothing runs', async ({
  page,
  browser,
}) => {
  const { sessionId, actionRecordId, approvalId } = await requestAboveLimit(page);

  await expect(page.getByRole('navigation', { name: 'Main' })).toContainText('Cases');
  await expect(page.getByRole('link', { name: 'Approvals' })).toHaveCount(0);
  const requester = await page.context().newPage();
  await requester.goto('/approvals');
  await expect(requester.getByRole('main').getByRole('alert')).toContainText(
    'Approvals are not available for your role.',
  );
  await expect(requester.getByRole('button', { name: /^Approve/ })).toHaveCount(0);
  expect((await decideDirectly(page, approvalId)).status()).toBe(403);
  const [waiting] = await recorded(page, sessionId);
  expect(waiting).toMatchObject({ status: 'pending_approval', approval: { status: 'pending' } });

  const context = await browser.newContext({ baseURL: WEB_ORIGIN });
  const approver = await context.newPage();
  await signIn(approver, USERS.manager.email);
  await approver.getByRole('link', { name: 'Approvals' }).click();
  await button(approver, `Reject: ${FULL_REFUND}`).click();
  const reason = 'The photos show an older crack.';
  const dialog = approver.getByRole('dialog', { name: 'Reject this request' });
  await dialog.getByLabel('Reason').fill(reason);
  await button(dialog, 'Reject request').click();
  await expect(decision(approver)).toContainText('Rejected. Nothing ran.');
  await expect(pendingApprovals(approver)).toHaveCount(0);

  const record = requests(page).getByRole('listitem').filter({ hasText: FULL_REFUND });
  await expect(record).toContainText('Status: Rejected', { timeout: 10_000 });
  await expect(record).toContainText(reason);

  const actions = await recorded(page, sessionId);
  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({
    id: actionRecordId,
    status: 'rejected',
    executedAt: null,
    approval: {
      id: approvalId,
      status: 'rejected',
      reason,
      decidedBy: { name: USERS.manager.name },
    },
  });
  const rejected = await approvalsIn(approver, 'rejected');
  expect(rejected.map((action) => action.approval?.id)).toEqual([approvalId]);
  expect(await approvalsIn(approver, 'approved')).toEqual([]);
  await context.close();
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
