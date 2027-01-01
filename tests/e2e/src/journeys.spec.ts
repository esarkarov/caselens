import AxeBuilder from '@axe-core/playwright';
import type { Browser, Locator, Page } from '@playwright/test';

import { approveCard, confirmReply, confirmation } from './approve-card';
import { expect, test } from './policy-watch';
import {
  HARNESS_URL,
  JOURNEY_CASES,
  JOURNEY_SCENARIOS,
  SEED_PASSWORD,
  USERS,
  WEB_ORIGIN,
} from './runs-setup';

/**
 * PRD 3.3 journeys 1 to 5 against the real API with the scripted fake agent. Each journey starts
 * from a freshly reset and seeded e2e database, so the order of the journeys does not matter.
 * Audit rows are read through the API with the session of the signed-in person.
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

interface AuditEntry {
  readonly type: string;
  readonly actor: { readonly name: string } | null;
  readonly subjectId: string;
  readonly sessionId: string | null;
  readonly caseId: string | null;
  readonly details: {
    readonly actionId?: string;
    readonly decision?: string;
    readonly reason?: string;
  };
}

interface OpenedCase {
  readonly sessionId: string;
  readonly caseId: string;
}

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name });
const runStatus = (page: Page) => page.getByRole('status', { name: 'Run status' });
const result = (page: Page) => page.getByRole('status', { name: 'Action result' });
const panel = (page: Page) => page.getByRole('region', { name: 'Record' });
const caseView = (page: Page) => page.getByRole('region', { name: 'Case view', exact: true });
const requests = (page: Page) => panel(page).getByRole('list', { name: 'Requests' });
const card = (page: Page, title: string) => page.getByRole('region', { name: title });

/** Waits for the server's own record of a request, not for the notice of an earlier one. */
async function expectDone(page: Page, summary: string): Promise<void> {
  await expect(requests(page).getByRole('listitem').filter({ hasText: summary })).toContainText(
    'Status: Done',
  );
}

/** A test with this tag starts with a past for the closed case; the others start without one. */
const CLOSED_CASE_HISTORY = '@closed-case-history';

test.beforeEach(async ({ request }, testInfo) => {
  const history = testInfo.tags.includes(CLOSED_CASE_HISTORY);
  const reset = await request.get(`${HARNESS_URL}/reset`, {
    params: { scenarios: JOURNEY_SCENARIOS, history: String(history) },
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
async function openCase(page: Page, email: string, externalRef: string): Promise<OpenedCase> {
  await signIn(page, email);

  const session = page.waitForResponse((response) =>
    /\/api\/v1\/cases\/[^/]+\/session$/.test(response.url()),
  );
  await page.getByRole('link', { name: new RegExp(`^${externalRef}:`) }).click();
  const { session: opened } = (await (await session).json()) as {
    session: { id: string; caseId: string };
  };
  await expect(page.getByTestId('investigation')).toBeVisible();
  await expect(runStatus(page)).toHaveText('No investigation yet');
  return { sessionId: opened.id, caseId: opened.caseId };
}

async function ask(page: Page, question: string): Promise<void> {
  await page.getByLabel('Question for the agent').fill(question);
  await button(page, 'Investigate').click();
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
}

/** The records the server stored for the session, read through the API as the signed-in user. */
async function recorded(page: Page, sessionId: string): Promise<ActionRecord[]> {
  const response = await page.request.get(`/api/v1/sessions/${sessionId}/actions`);
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { actions: ActionRecord[] }).actions;
}

/** Every audit row of the case, read through the API as the signed-in user. */
async function auditOf(page: Page, { sessionId, caseId }: OpenedCase): Promise<AuditEntry[]> {
  const response = await page.request.get(`/api/v1/sessions/${sessionId}/audit?limit=100`);
  expect(response.status()).toBe(200);
  const { items, nextCursor } = (await response.json()) as {
    items: AuditEntry[];
    nextCursor: string | null;
  };
  expect(nextCursor).toBeNull();
  for (const entry of items) expect(entry).toMatchObject({ sessionId, caseId });
  return items;
}

interface ExpectedRow {
  readonly type: string;
  readonly actor: string;
  readonly subjectId: string | undefined;
  readonly actionId: string;
}

/** The action and approval rows of the case are exactly these, whatever their order. */
async function expectAudit(
  page: Page,
  opened: OpenedCase,
  expected: readonly ExpectedRow[],
): Promise<void> {
  const rows = (await auditOf(page, opened))
    .filter(({ type }) => !type.startsWith('run.'))
    .map(({ type, actor, subjectId, details }) => ({
      type,
      actor: actor?.name,
      subjectId,
      actionId: details.actionId,
    }));
  const byText = (a: object, b: object) => JSON.stringify(a).localeCompare(JSON.stringify(b));
  expect(rows.sort(byText)).toEqual(
    expected
      .map(({ type, actor, subjectId, actionId }) => ({ type, actor, subjectId, actionId }))
      .sort(byText),
  );
}

/** The two rows of an action that one person asked for and the server ran at once. */
const requestedAndExecuted = (
  action: ActionRecord | undefined,
  actor: string,
): readonly ExpectedRow[] =>
  ['action.requested', 'action.executed'].map((type) => ({
    type,
    actor,
    subjectId: action?.id,
    actionId: action?.actionId ?? 'no action was recorded',
  }));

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
  const opened = await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);

  await ask(page, 'Why is order 8f3a21 late?');
  await expect(page.getByRole('list', { name: 'Phase list' })).toContainText(
    'Gathering case facts',
  );
  await page.getByText('Technical details').click();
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
  await expect(button(reply, 'Send reply…')).toBeDisabled();
  await (await enabled(button(reply, 'Request revision'))).click();
  await expect(result(page)).toHaveText('Information: Sent to the agent. It is working on it.');
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
  await expect(card(page, 'Reply to the customer').getByLabel('Draft text')).toHaveValue(
    new RegExp(`${addition.trim()}$`),
  );

  await approveCard(page, 'Refund the shipping fee');
  await expect(result(page)).toHaveText('Success: Done: Refund 6.00 USD on order ORD-8F3A21.');
  await expectDone(page, 'Refund 6.00 USD on order ORD-8F3A21');
  await expect(caseView(page)).toContainText('Done: Refund 6.00 USD on order ORD-8F3A21');

  await (await enabled(button(card(page, 'Reply to the customer'), 'Send reply…'))).click();
  await confirmReply(page, addition.trim());
  await expectDone(page, 'Send this reply to the customer by email');
  await expect(result(page)).toHaveText('Success: Done: Send this reply to the customer by email.');
  await expect(requests(page).getByRole('listitem')).toHaveCount(2);
  await expect(requests(page)).not.toContainText('Waiting');

  const actions = await recorded(page, opened.sessionId);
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
  await expectAudit(page, opened, [
    ...requestedAndExecuted(refundRecord, USERS.tier1.name),
    ...requestedAndExecuted(replyRecord, USERS.tier1.name),
  ]);
});

const FULL_REFUND = 'Refund 57.00 USD on order ORD-91C0D4';
const pendingApprovals = (page: Page) => page.getByRole('list', { name: 'Pending approvals' });
const decision = (page: Page) => page.getByRole('status', { name: 'Decision result' });

/** The tier 1 agent asks for a refund above their limit; nothing runs, and an approval waits. */
async function requestAboveLimit(page: Page) {
  const opened = await openCase(page, USERS.tier1.email, JOURNEY_CASES.aboveLimit);
  const { sessionId } = opened;
  await ask(page, 'Can we refund the broken lamp?');
  const refund = card(page, 'Refund the full order');
  await expect(refund).toContainText(FULL_REFUND);
  await approveCard(page, 'Refund the full order');
  await expect(result(page)).toHaveText(
    `Information: Waiting for approval: ${FULL_REFUND}. Nothing has run yet.`,
  );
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
  const asked = {
    type: 'approval.requested',
    actor: USERS.tier1.name,
    subjectId: action.id,
    actionId: 'issueRefund',
  } as const;
  await expectAudit(page, opened, [asked]);
  return { opened, sessionId, actionRecordId: action.id, approvalId: action.approval.id, asked };
}

/** The approval rows the server lists in one status, read as a signed-in approver. */
async function approvalsIn(page: Page, status: string): Promise<ActionRecord[]> {
  const response = await page.request.get(`/api/v1/approvals?status=${status}`);
  expect(response.ok()).toBe(true);
  const { items } = (await response.json()) as { items: { action: ActionRecord }[] };
  return items.map((item) => item.action);
}

/** What the web client sends with a mutation: the origin and the token its page reads. */
async function mutationHeaders(page: Page): Promise<Record<string, string>> {
  const cookies = await page.evaluate(() => document.cookie);
  const token = /(?:^|;\s*)caselens-csrf=([^;]+)/.exec(cookies)?.[1];
  return { origin: WEB_ORIGIN, ...(token === undefined ? {} : { 'x-csrf-token': token }) };
}

const decideDirectly = async (page: Page, approvalId: string) =>
  page.request.post(`/api/v1/approvals/${approvalId}/decision`, {
    headers: await mutationHeaders(page),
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

test('journey 1 with the keyboard only: the refund is approved and a revision of the draft requested', async ({
  page,
}) => {
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page, 'Why is order 8f3a21 late?');

  const approve = button(card(page, 'Refund the shipping fee'), 'Approve');
  await expect(approve).toBeEnabled();
  await tabTo(page, approve);
  await page.keyboard.press('Enter');
  const asked = confirmation(page, 'Refund 6.00 USD on order ORD-8F3A21');
  await expect(button(asked, 'Cancel')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(asked, 'Approve')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(result(page)).toHaveText('Success: Done: Refund 6.00 USD on order ORD-8F3A21.');

  const reply = card(page, 'Reply to the customer');
  await tabTo(page, reply.getByLabel('Draft text'));
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Thank you!');
  await expect(button(reply, 'Send reply…')).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(button(reply, 'Request revision')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(result(page)).toHaveText('Information: Sent to the agent. It is working on it.');
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
  await expect(card(page, 'Reply to the customer').getByLabel('Draft text')).toHaveValue(
    /Thank you!$/,
  );
});

test('journey 2: a refund above the limit is approved with the keyboard and runs once', async ({
  page,
  browser,
}) => {
  const { opened, sessionId, actionRecordId, approvalId, asked } = await requestAboveLimit(page);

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

  await tabTo(approver, button(row, `Approve refund: ${FULL_REFUND}`));
  await approver.keyboard.press('Enter');
  const confirmation = approver.getByRole('dialog', { name: `${FULL_REFUND}?` });
  await expect(confirmation).toContainText('The server runs it as soon as you approve.');
  await expect(button(confirmation, 'Cancel')).toBeFocused();
  await expectNoSeriousViolations(approver);
  await tabTo(approver, button(confirmation, 'Approve refund'));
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
  const approvedAndRun = [
    asked,
    {
      type: 'approval.approved',
      actor: USERS.tier2.name,
      subjectId: approvalId,
      actionId: 'issueRefund',
    },
    {
      type: 'action.executed',
      actor: USERS.tier1.name,
      subjectId: actionRecordId,
      actionId: 'issueRefund',
    },
  ];
  await expectAudit(page, opened, approvedAndRun);
  await expectAudit(approver, opened, approvedAndRun);
  await context.close();
});

test('journey 2: the requester cannot approve, the approver rejects with a reason, nothing runs', async ({
  page,
  browser,
}) => {
  const { opened, sessionId, actionRecordId, approvalId, asked } = await requestAboveLimit(page);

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
  await button(approver, `Reject…: ${FULL_REFUND}`).click();
  const reason = 'The photos show an older crack.';
  const dialog = approver.getByRole('dialog', { name: 'Reject this refund?' });
  await dialog.getByLabel('Reason').fill(reason);
  await button(dialog, 'Reject refund').click();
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
  await expectAudit(approver, opened, [
    asked,
    {
      type: 'approval.rejected',
      actor: USERS.manager.name,
      subjectId: approvalId,
      actionId: 'issueRefund',
    },
  ]);
  await context.close();
});

test('journey 3: account access flag, escalation instead of a refund, no sensitive fields', async ({
  page,
}) => {
  const opened = await openCase(page, USERS.tier2.email, JOURNEY_CASES.accountAccess);

  await ask(page, 'Why can the customer not sign in?');
  const escalation = card(page, 'Escalate to tier 2');
  await expect(escalation).toContainText('Escalate this case');
  await expect(escalation).toContainText(
    /Reason proposed by the agent, not checked by the server: “Account access case with a security flag; policy /,
  );
  await expect(page.getByText(/security flag on this account/)).toBeVisible();
  await expect(page.getByRole('region', { name: /Refund/ })).toHaveCount(0);
  const draft = card(page, 'Reply to the customer').getByLabel('Draft text');
  const body = await draft.inputValue();
  for (const sensitive of ['SEC-0003', 'locked', 'failed sign-ins', '@customers.example']) {
    expect(body).not.toContain(sensitive);
  }
  await expectNoSeriousViolations(page);

  await approveCard(page, 'Escalate to tier 2');
  await expectDone(page, 'Escalate this case');
  await expect(result(page)).toHaveText(/^Success: Done: Escalate this case\. /);
  await (await enabled(button(card(page, 'Reply to the customer'), 'Send reply…'))).click();
  await confirmReply(page, /\S/);
  await expectDone(page, 'Send this reply to the customer by email');
  await expect(result(page)).toHaveText('Success: Done: Send this reply to the customer by email.');

  const actions = await recorded(page, opened.sessionId);
  expect(actions.map((action) => [action.actionId, action.status]).sort()).toEqual([
    ['escalateCase', 'executed'],
    ['sendReply', 'executed'],
  ]);
  expect(actions.every((action) => action.requestedBy.name === USERS.tier2.name)).toBe(true);
  const sent = actions.find((action) => action.actionId === 'sendReply');
  expect(sent?.args).toEqual({ body });
  const escalated = actions.find((action) => action.actionId === 'escalateCase');
  expect(escalated?.summary).toBe(
    `Escalate this case. Reason proposed by the agent, not checked by the server: “${String(escalated?.args.reason)}”`,
  );
  await expectAudit(
    page,
    opened,
    actions.flatMap((action) => requestedAndExecuted(action, USERS.tier2.name)),
  );
});

test('journey 4: missing facts, a form, a re-plan of the same surface, then a note', async ({
  page,
}) => {
  const opened = await openCase(page, USERS.manager.email, JOURNEY_CASES.missingFacts);
  const { sessionId } = opened;

  await ask(page, 'Can we refund this customer?');
  const form = page.getByRole('form', { name: 'Missing facts' });
  await expect(form).toBeVisible();
  const before = await snapshotOf(page, sessionId);
  await expectNoSeriousViolations(page);

  await form.getByLabel('Order number').fill('ORD-0A1B2C');
  await form.getByLabel('Purchase date').fill('2026-10-02');
  await button(form, 'Send to the agent').click();
  await expect(result(page)).toHaveText('Information: Sent to the agent. It is working on it.');
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });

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
  await (await enabled(button(note, 'Add note'))).click();
  await expectDone(page, 'Add this note to the case');
  await expect(result(page)).toHaveText('Success: Done: Add this note to the case.');

  const actions = await recorded(page, sessionId);
  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({
    actionId: 'addNote',
    status: 'executed',
    summary: 'Add this note to the case',
    requestedBy: { name: USERS.manager.name },
  });
  expect(String(actions[0]?.args.body)).toContain('ORD-0A1B2C');
  await expectAudit(page, opened, requestedAndExecuted(actions[0], USERS.manager.name));
});

const CHAIRS_REFUND = 'Refund 134.00 USD on order ORD-0A1B2C';
const steps = (page: Page) => page.getByRole('list', { name: 'Steps' });
const currentStep = (page: Page) => page.getByRole('status', { name: 'Current step' });
const replayedView = (page: Page) => page.getByRole('group', { name: 'Case view at this step' });

/** The closed case and its session, found through the API as a signed-in reader. */
async function closedCase(page: Page): Promise<OpenedCase> {
  const response = await page.request.get('/api/v1/cases?limit=100&status=closed');
  const { items } = (await response.json()) as { items: { id: string; externalRef: string }[] };
  const caseId = items.find((item) => item.externalRef === JOURNEY_CASES.closed)?.id;
  if (caseId === undefined) throw new Error('The closed case is not listed');
  const opened = await page.request.post(`/api/v1/cases/${caseId}/session`, {
    headers: await mutationHeaders(page),
  });
  const { session } = (await opened.json()) as { session: { id: string } };
  return { caseId, sessionId: session.id };
}

const withHistory = { tag: CLOSED_CASE_HISTORY };

test(
  'journey 5: a manager replays a closed case and checks its audit entries',
  withHistory,
  async ({ page }) => {
    await signIn(page, USERS.manager.email);
    await page.getByRole('link', { name: new RegExp(`^${JOURNEY_CASES.closed}:`) }).click();
    await page.getByRole('link', { name: 'Log and replay' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      `Log and replay: ${JOURNEY_CASES.closed}`,
    );
    await expect(page.getByText(/Status: Closed$/)).toBeVisible();

    await expect(steps(page).getByRole('listitem').first()).toContainText(
      `${USERS.tier1.name} (person)`,
    );
    await expect(steps(page).getByRole('listitem').first()).toContainText(
      'Started a run of the agent',
    );
    await expect(currentStep(page)).toContainText('Step 1 of');
    await expect(page.getByText('There was no case view yet at this step.')).toBeVisible();
    await expect(page.getByText('No action had been requested.')).toBeVisible();

    const proposed = steps(page).getByRole('button', { name: /^Published the case view/ });
    await tabTo(page, proposed);
    await page.keyboard.press('Enter');
    await expect(proposed).toHaveAttribute('aria-current', 'step');
    const refund = replayedView(page).getByRole('region', { name: 'Refund the full order' });
    await expect(refund).toContainText(CHAIRS_REFUND);
    await expect(button(refund, 'Approve')).toBeDisabled();
    await expect(page.getByText('No action had been requested.')).toBeVisible();
    await expectNoSeriousViolations(page);

    const last = await steps(page).getByRole('listitem').count();
    const next = button(page, 'Next step');
    await next.focus();
    while (!(await currentStep(page).textContent())?.startsWith(`Step ${String(last)} of`)) {
      await page.keyboard.press('Enter');
    }
    await expect(next).toBeFocused();
    await expect(replayedView(page)).toContainText(`Done: ${CHAIRS_REFUND}`);
    await expect(
      page.getByRole('list', { name: 'Decisions so far' }).getByRole('listitem'),
    ).toHaveText([
      `${USERS.tier1.name} (person): Requested, and the server asked for approval: ${CHAIRS_REFUND}`,
      `${USERS.tier2.name} (person): Approved: ${CHAIRS_REFUND}`,
      `${USERS.tier1.name} (person): The server executed the request: ${CHAIRS_REFUND}`,
    ]);
    const entries = page.getByRole('table', { name: 'Audit entries of this case' });
    await expect(entries.getByRole('rowheader')).toHaveText([
      'Action executed',
      'Approval granted',
      'Approval requested',
      'Run ended',
      'Run started',
    ]);
    await expectNoSeriousViolations(page);

    const closed = await closedCase(page);
    const [executed] = await recorded(page, closed.sessionId);
    expect(executed).toMatchObject({
      status: 'executed',
      summary: CHAIRS_REFUND,
      requestedBy: { name: USERS.tier1.name },
      approval: { status: 'approved', decidedBy: { name: USERS.tier2.name } },
    });
    const actionId = 'issueRefund';
    await expectAudit(page, closed, [
      {
        type: 'approval.requested',
        actor: USERS.tier1.name,
        subjectId: executed?.id,
        actionId,
      },
      {
        type: 'approval.approved',
        actor: USERS.tier2.name,
        subjectId: executed?.approval?.id,
        actionId,
      },
      { type: 'action.executed', actor: USERS.tier1.name, subjectId: executed?.id, actionId },
    ]);
    const log = await page.request.get(`/api/v1/sessions/${closed.sessionId}/log?limit=200`);
    const { entries: events, nextAfter } = (await log.json()) as {
      entries: { seq: number; event: { type: string } }[];
      nextAfter: number | null;
    };
    expect(nextAfter).toBeNull();
    expect(events.map(({ seq }) => seq)).toEqual(events.map((_event, index) => index + 1));
    expect(events.slice(-3).map(({ event }) => event.type)).toEqual([
      'approval.updated',
      'action.result',
      'surface.patch',
    ]);

    await page.getByRole('link', { name: 'Audit log', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Audit log' })).toBeVisible();
    await page.getByLabel('What').selectOption({ label: 'Approval granted' });
    await button(page, 'Apply filters').click();
    const organization = page.getByRole('table', { name: 'Audit entries of the organization' });
    await expect(organization.getByRole('rowheader')).toHaveText(['Approval granted']);
    await expect(organization).toContainText(USERS.tier2.name);
    await expect(organization.getByRole('link', { name: 'Log and replay' })).toHaveAttribute(
      'href',
      `/cases/${closed.caseId}/log`,
    );
    await expectNoSeriousViolations(page);
  },
);

test(
  'journey 5: an admin is refused the replay and reads audit metadata only',
  withHistory,
  async ({ page, browser }) => {
    const context = await browser.newContext({ baseURL: WEB_ORIGIN });
    const manager = await context.newPage();
    await signIn(manager, USERS.manager.email);
    const { caseId, sessionId } = await closedCase(manager);
    await context.close();

    await signIn(page, USERS.admin.email);
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText([
      'Policies',
      'Audit log',
      'Usage',
      'Settings',
    ]);
    await page.goto(`/cases/${caseId}/log`);
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'The log of a case is not available for your role.',
    );
    await expect(steps(page)).toHaveCount(0);
    for (const read of ['log', 'audit']) {
      const response = await page.request.get(`/api/v1/sessions/${sessionId}/${read}`);
      expect(response.status(), read).toBe(403);
    }

    await page.getByRole('link', { name: 'Audit log', exact: true }).click();
    await expect(page.getByText(/without details or case content/)).toBeVisible();
    const rows = page.getByRole('table', { name: 'Audit entries of the organization' });
    const response = await page.request.get('/api/v1/audit?limit=100');
    const { items } = (await response.json()) as { items: AuditEntry[] };
    const signIns = items.filter(({ type }) => type === 'auth.signed_in');
    const ofCase = items.filter(({ type }) => type !== 'auth.signed_in');
    await expect(rows.getByRole('rowheader')).toHaveCount(items.length);
    await expect(rows).not.toContainText('Action:');
    await expect(rows.getByRole('link')).toHaveCount(0);
    expect(ofCase).toHaveLength(5);
    for (const entry of ofCase) expect(entry).toMatchObject({ caseId, details: {} });
    expect(signIns.map(({ actor }) => actor?.name)).toEqual(
      expect.arrayContaining([USERS.admin.name, USERS.manager.name]),
    );
    for (const entry of signIns) {
      expect(entry).toMatchObject({ subjectType: 'user', sessionId: null, caseId: null });
    }
    expect(items.every(({ details }) => Object.keys(details).length === 0)).toBe(true);
  },
);

test(
  'journey 5: a tier 1 agent cannot find the log of a case that is not theirs',
  withHistory,
  async ({ page, browser }) => {
    const context = await browser.newContext({ baseURL: WEB_ORIGIN });
    const manager = await context.newPage();
    await signIn(manager, USERS.manager.email);
    const { caseId, sessionId } = await closedCase(manager);
    await context.close();

    await signIn(page, USERS.tier1.email);
    await expect(
      page.getByRole('link', { name: new RegExp(`^${JOURNEY_CASES.closed}:`) }),
    ).toHaveCount(0);
    await page.goto(`/cases/${caseId}/log`);
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(
      'Information: This case does not exist, or you cannot see it.',
    );
    await expect(steps(page)).toHaveCount(0);
    for (const read of ['log', 'audit']) {
      const response = await page.request.get(`/api/v1/sessions/${sessionId}/${read}`);
      expect(response.status(), read).toBe(404);
    }
    await page.goto('/audit');
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'The audit log is not available for your role.',
    );
  },
);

interface UsageSums {
  readonly runs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costMicros: number | null;
  readonly runsWithoutCost: number;
  readonly testRuns: number;
}

interface UsageAnswer {
  readonly rows: readonly (UsageSums & { readonly name: string; readonly day: string })[];
  readonly totals: UsageSums;
}

/** The same words the screen uses, written here again so the test does not trust the screen. */
const costText = ({ costMicros: micros, runs, runsWithoutCost, testRuns }: UsageSums): string => {
  if (micros === null) return `Not complete (${String(runsWithoutCost)} of ${String(runs)})`;
  if (micros === 0 && testRuns === runs) return '0.00 USD (test)';
  if (micros > 0 && micros < 10_000) return 'less than 0.01 USD';
  const dollars = (Math.round(micros / 10_000) / 100).toLocaleString('en', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${dollars} USD`;
};
const countText = (value: number) => value.toLocaleString('en');

const UTC_DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const UTC_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});
const UTC_TIME_SECONDS = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});
const dayText = (day: string) => UTC_DAY.format(new Date(day));
const timeText = (at: string) => `${UTC_TIME.format(new Date(at))} UTC`;
const secondsText = (at: string) => `${UTC_TIME_SECONDS.format(new Date(at))} UTC`;

/** Avery (tier 1) and Blake (tier 2) each run the agent once, in a context of their own. */
async function runAsTierOneAndTwo(browser: Browser): Promise<void> {
  for (const [who, externalRef] of [
    [USERS.tier2, JOURNEY_CASES.accountAccess],
    [USERS.tier1, JOURNEY_CASES.lateDelivery],
  ] as const) {
    const context = await browser.newContext({ baseURL: WEB_ORIGIN });
    const page = await context.newPage();
    await openCase(page, who.email, externalRef);
    await ask(page, 'What happened with this order?');
    await context.close();
  }
}

/**
 * Opens Usage from the navigation, reads the rows of the same days through the API with the
 * signed-in session, and checks that the table shows exactly those rows and totals.
 */
async function usageOnScreen(page: Page): Promise<UsageAnswer> {
  const asked = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/usage',
  );
  await page.getByRole('link', { name: 'Usage', exact: true }).click();
  const { search } = new URL((await asked).url());
  const response = await page.request.get(`/api/v1/usage${search}`);
  expect(response.status()).toBe(200);
  const usage = (await response.json()) as UsageAnswer;

  const rows = page.getByRole('table', { name: 'Usage per person and UTC day' }).getByRole('row');
  const people = rows.filter({ hasNotText: 'Day total' });
  await expect(people).toHaveCount(usage.rows.length + 2);
  const shared = [...new Set(usage.rows.map(({ day }) => day))].filter(
    (day) => usage.rows.filter((row) => row.day === day).length > 1,
  );
  await expect(rows.filter({ hasText: 'Day total' })).toHaveCount(shared.length);
  for (const [index, row] of usage.rows.entries()) {
    await expect(people.nth(index + 1).locator('th, td')).toHaveText([
      dayText(row.day),
      row.name,
      countText(row.runs),
      countText(row.inputTokens),
      countText(row.outputTokens),
      costText(row),
    ]);
  }
  const { totals } = usage;
  await expect(rows.last().locator('th, td')).toHaveText([
    'Total',
    countText(totals.runs),
    countText(totals.inputTokens),
    countText(totals.outputTokens),
    costText(totals),
  ]);
  expect(totals.testRuns).toBe(totals.runs);
  const costless = usage.rows.filter(({ costMicros }) => costMicros === null).length;
  process.stdout.write(
    `[measured] usage rows without a cost: ${String(costless)} of ${String(usage.rows.length)}; totals cost ${totals.costMicros === null ? 'null' : 'recorded'}\n`,
  );
  return usage;
}

test('usage: a tier 1 agent sees only their own runs, as the server recorded them', async ({
  page,
  browser,
}) => {
  await runAsTierOneAndTwo(browser);
  await signIn(page, USERS.tier1.email);

  const usage = await usageOnScreen(page);

  await expect(page.getByText('Your usage: the runs you started.')).toBeVisible();
  expect(usage.rows.map(({ name, runs }) => ({ name, runs }))).toEqual([
    { name: USERS.tier1.name, runs: 1 },
  ]);
  expect(usage.totals.runs).toBe(1);
  await expect(page.getByRole('main')).not.toContainText(USERS.tier2.name);
});

test('usage: a manager sees the runs of the organization, as the server recorded them', async ({
  page,
  browser,
}) => {
  await runAsTierOneAndTwo(browser);
  await signIn(page, USERS.manager.email);

  const usage = await usageOnScreen(page);

  await expect(page.getByText('Organization usage: the runs every member started.')).toBeVisible();
  expect(
    usage.rows
      .map(({ name, runs }) => ({ name, runs }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  ).toEqual([
    { name: USERS.tier1.name, runs: 1 },
    { name: USERS.tier2.name, runs: 1 },
  ]);
  expect(usage.totals.runs).toBe(2);
});

interface MemberRow {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}

interface RoleChangeEntry {
  readonly type: string;
  readonly actor: { readonly name: string } | null;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly sessionId: string | null;
  readonly caseId: string | null;
  readonly requestId: string;
  readonly details: Record<string, unknown>;
}

const mainLinks = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link');
const memberRow = (page: Page, name: string) =>
  page
    .getByRole('table', { name: 'Members and their roles' })
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name, exact: true }) });

/** Changes a role on the settings screen after its one confirmation; answers the request id. */
async function changeRoleOnScreen(page: Page, name: string, from: string, to: string) {
  await page.getByLabel(`New role for ${name}`).selectOption({ label: to });
  await button(page, `Change role: ${name}`).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(`Change ${name} from ${from} to ${to}?`);
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname.startsWith('/api/v1/members/'),
  );
  await button(dialog, 'Change role').click();
  const answer = await answered;
  expect(answer.status()).toBe(200);
  await expect(page.getByRole('status', { name: 'Role change result' })).toContainText(
    `Changed. ${name} is now ${to}.`,
  );
  await expect(memberRow(page, name).getByRole('cell').nth(1)).toHaveText(to);
  return answer.headers()['x-request-id'];
}

test('members: an admin makes a tier 1 agent tier 2, which applies on their next request', async ({
  page,
  browser,
}) => {
  const context = await browser.newContext({ baseURL: WEB_ORIGIN });
  const agent = await context.newPage();
  await signIn(agent, USERS.tier1.email);
  await expect(mainLinks(agent)).toHaveText(['Cases', 'Policies', 'Usage']);
  await agent.goto('/approvals');
  await expect(agent.getByRole('main').getByRole('alert')).toContainText(
    'Approvals are not available for your role.',
  );

  await signIn(page, USERS.admin.email);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  const own = memberRow(page, USERS.admin.name);
  await expect(own).toContainText('You. Nobody changes their own role.');
  await expect(own.getByRole('combobox')).toHaveCount(0);
  await expect(own.getByRole('button')).toHaveCount(0);
  await expectNoSeriousViolations(page);
  const promotedRequest = await changeRoleOnScreen(
    page,
    USERS.tier1.name,
    'Tier 1 agent',
    'Tier 2 agent',
  );

  await agent.goto('/approvals');
  await expect(agent.getByRole('tab', { name: 'Waiting', selected: true })).toBeVisible();
  await expect(mainLinks(agent)).toHaveText(['Cases', 'Approvals', 'Policies', 'Usage']);
  expect((await agent.request.get('/api/v1/approvals')).status()).toBe(200);
  await context.close();

  const listed = await page.request.get('/api/v1/members');
  expect(listed.status()).toBe(200);
  const { members } = (await listed.json()) as { members: MemberRow[] };
  const idOf = (name: string) => {
    const found = members.find((member) => member.name === name);
    if (!found) throw new Error(`No member ${name}`);
    return found.id;
  };
  expect(members.find((member) => member.name === USERS.tier1.name)?.role).toBe('tier2');
  const patchOwn = async (role: string) =>
    page.request.patch(`/api/v1/members/${idOf(USERS.admin.name)}`, {
      data: { role },
      headers: await mutationHeaders(page),
    });

  const lastAdmin = await patchOwn('tier1');
  expect(lastAdmin.status()).toBe(409);
  expect(await lastAdmin.json()).toMatchObject({
    error: { code: 'conflict', message: 'The organization must keep at least one admin' },
  });

  const secondAdminRequest = await changeRoleOnScreen(
    page,
    USERS.manager.name,
    'Manager',
    'Administrator',
  );
  const ownRole = await patchOwn('manager');
  expect(ownRole.status()).toBe(409);
  expect(await ownRole.json()).toMatchObject({
    error: { code: 'conflict', message: 'You cannot change your own role' },
  });

  const audit = await page.request.get('/api/v1/audit?type=member.role_changed');
  expect(audit.status()).toBe(200);
  const { items } = (await audit.json()) as { items: RoleChangeEntry[] };
  expect(items).toEqual([
    {
      id: expect.any(String) as unknown,
      createdAt: expect.any(String) as unknown,
      type: 'member.role_changed',
      actor: { userId: expect.any(String) as unknown, name: USERS.admin.name },
      subjectType: 'member',
      subjectId: idOf(USERS.manager.name),
      sessionId: null,
      caseId: null,
      requestId: secondAdminRequest,
      details: {},
    },
    {
      id: expect.any(String) as unknown,
      createdAt: expect.any(String) as unknown,
      type: 'member.role_changed',
      actor: { userId: expect.any(String) as unknown, name: USERS.admin.name },
      subjectType: 'member',
      subjectId: idOf(USERS.tier1.name),
      sessionId: null,
      caseId: null,
      requestId: promotedRequest,
      details: {},
    },
  ]);
});

test('journey 2: a requester promoted to tier 2 cannot approve their own refund, a manager approves it and it runs once', async ({
  page,
  browser,
}) => {
  const { opened, sessionId, actionRecordId, approvalId, asked } = await requestAboveLimit(page);

  const adminContext = await browser.newContext({ baseURL: WEB_ORIGIN });
  const admin = await adminContext.newPage();
  await signIn(admin, USERS.admin.email);
  await admin.getByRole('link', { name: 'Settings', exact: true }).click();
  await changeRoleOnScreen(admin, USERS.tier1.name, 'Tier 1 agent', 'Tier 2 agent');
  await adminContext.close();

  await page.goto('/approvals');
  await expect(page.getByRole('heading', { level: 1, name: 'Approvals' })).toBeVisible();
  const own = pendingApprovals(page).getByRole('listitem');
  await expect(own).toHaveCount(1);
  await expect(own).toContainText(FULL_REFUND);
  await expect(own).toContainText(USERS.tier1.name);
  await expect(own).toContainText('You sent this request');
  await expect(own).toContainText('Someone else has to decide it: a tier 2 agent or a manager.');
  await expect(own.getByRole('button')).toHaveCount(0);
  const refusal = await decideDirectly(page, approvalId);
  expect(refusal.status()).toBe(403);
  expect(await refusal.json()).toMatchObject({
    error: { code: 'action_denied', message: 'The action was denied: self_approval' },
  });
  await expect(pendingApprovals(page).getByRole('listitem')).toHaveCount(1);

  const [waiting] = await recorded(page, sessionId);
  expect(waiting).toMatchObject({
    id: actionRecordId,
    status: 'pending_approval',
    executedAt: null,
    approval: { id: approvalId, status: 'pending', decidedBy: null },
  });
  const refused = {
    type: 'approval.refused',
    actor: USERS.tier1.name,
    subjectId: approvalId,
    actionId: 'issueRefund',
  } as const;
  await expectAudit(page, opened, [asked, refused]);
  const refusals = (await auditOf(page, opened)).filter(({ type }) => type === refused.type);
  expect(refusals.map(({ details }) => details)).toEqual([
    { actionId: 'issueRefund', decision: 'approve', reason: 'self_approval' },
  ]);

  const managerContext = await browser.newContext({ baseURL: WEB_ORIGIN });
  const manager = await managerContext.newPage();
  await signIn(manager, USERS.manager.email);
  await manager.getByRole('link', { name: 'Approvals' }).click();
  await button(pendingApprovals(manager), `Approve refund: ${FULL_REFUND}`).click();
  await button(manager.getByRole('dialog', { name: `${FULL_REFUND}?` }), 'Approve refund').click();
  await expect(decision(manager)).toContainText('Approved. The server ran the action.');
  await expect(pendingApprovals(manager)).toHaveCount(0);

  const [executed] = await recorded(manager, sessionId);
  expect(executed).toMatchObject({
    id: actionRecordId,
    status: 'executed',
    summary: FULL_REFUND,
    requestedBy: { name: USERS.tier1.name },
    approval: { id: approvalId, status: 'approved', decidedBy: { name: USERS.manager.name } },
  });
  expect(executed?.executedAt).not.toBeNull();
  expect((await approvalsIn(manager, 'approved')).map((action) => action.approval?.id)).toEqual([
    approvalId,
  ]);
  expect(await approvalsIn(manager, 'pending')).toEqual([]);
  expect((await decideDirectly(manager, approvalId)).status()).toBe(409);
  expect(await recorded(page, sessionId)).toEqual([executed]);
  const refusedThenRun = [
    asked,
    refused,
    {
      type: 'approval.approved',
      actor: USERS.manager.name,
      subjectId: approvalId,
      actionId: 'issueRefund',
    },
    {
      type: 'action.executed',
      actor: USERS.tier1.name,
      subjectId: actionRecordId,
      actionId: 'issueRefund',
    },
  ];
  await expectAudit(page, opened, refusedThenRun);
  await expectAudit(manager, opened, refusedThenRun);
  await managerContext.close();
});

interface QueueCase {
  readonly externalRef: string;
  readonly subject: string;
  readonly assigneeUserId: string | null;
}

interface PolicyVersion {
  readonly version: number;
  readonly status: string;
  readonly createdAt: string;
  readonly limits: {
    readonly refundApprovalLimitMinor: Readonly<
      Record<'tier1' | 'tier2' | 'manager' | 'admin', number>
    >;
  };
}

const queueLinks = (page: Page, name: string) =>
  page.getByRole('table', { name, exact: true }).getByRole('link');

const queueLabel = (item: QueueCase) => item.subject;

test('filters and policies: a tier 2 agent narrows the queue to their cases, then reads the limits the server holds', async ({
  page,
}) => {
  await signIn(page, USERS.tier2.email);
  const me = (await (await page.request.get('/api/v1/me')).json()) as {
    principal: { userId: string; role: string };
  };
  expect(me.principal.role).toBe('tier2');
  const every = (await (await page.request.get('/api/v1/cases?limit=100')).json()) as {
    items: QueueCase[];
  };
  const assigned = every.items.filter((item) => item.assigneeUserId === me.principal.userId);
  expect(assigned.map((item) => item.externalRef).sort()).toEqual(['HG-1003', 'HG-1006']);
  expect(every.items.length).toBeGreaterThan(assigned.length);

  await expect(queueLinks(page, 'Cases')).toHaveText(every.items.map(queueLabel));
  await expect(
    page.getByRole('table', { name: 'Cases', exact: true }).locator('tbody tr td:first-child'),
  ).toHaveText(every.items.map((item) => item.externalRef));
  const toggle = page.getByRole('switch', { name: 'Assigned to me' });
  await expect(toggle).not.toBeChecked();
  await toggle.focus();
  await page.keyboard.press('Space');

  await expect(page).toHaveURL(/\/cases\?assigned=me$/);
  await expect(toggle).toBeChecked();
  await expect(queueLinks(page, 'Cases assigned to you')).toHaveText(assigned.map(queueLabel));
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(queueLinks(page, 'Cases assigned to you')).toHaveText(assigned.map(queueLabel));
  await expectNoSeriousViolations(page);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Policies', exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible();
  const held = (await (await page.request.get('/api/v1/policies')).json()) as {
    items: PolicyVersion[];
  };
  expect(held.items.length).toBeGreaterThan(0);
  for (const version of held.items) {
    const number = String(version.version);
    const inForce = version.status === 'active';
    const section = page.getByRole('region', {
      name: `Version ${number}, ${inForce ? 'in force' : version.status}`,
      exact: true,
    });
    await expect(section).toContainText(timeText(version.createdAt));
    if (!inForce) {
      await expect(section).toContainText('Not in force.');
      await button(section, `Show version ${number}`).click();
    }
    const limits = version.limits.refundApprovalLimitMinor;
    const table = section.getByRole('table', { name: `Refund limits, version ${number}` });
    await expect(table.getByRole('rowheader')).toHaveText([
      'Tier 1 agent',
      'Tier 2 agent',
      'Manager',
      'Administrator',
    ]);
    await expect(table.getByRole('cell')).toHaveText(
      [limits.tier1, limits.tier2, limits.manager, limits.admin].map((minor) =>
        minor === 0 ? 'None' : (minor / 100).toFixed(2),
      ),
    );
  }
  await expectNoSeriousViolations(page);
});

test('times: approvals and the audit log show every time in UTC, whatever the browser zone', async ({
  page,
  browser,
}) => {
  await requestAboveLimit(page);
  const zone = 'Pacific/Kiritimati';
  const context = await browser.newContext({ baseURL: WEB_ORIGIN, timezoneId: zone });
  const manager = await context.newPage();
  expect(await manager.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(zone);
  await signIn(manager, USERS.manager.email);

  for (const [path, heading, expected] of [
    ['/approvals', 'Approvals', timeText],
    ['/audit', 'Audit log', secondsText],
  ] as const) {
    await manager.goto(path);
    await expect(manager.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    const times = manager.getByRole('main').locator('time');
    await expect(times.first()).toBeVisible();
    for (const time of await times.all()) {
      const at = await time.getAttribute('datetime');
      expect(at, 'a time names its instant').not.toBeNull();
      await expect(time).toHaveText(expected(at ?? ''));
      await expect(time).toHaveText(/ UTC$/);
    }
    await expectNoSeriousViolations(manager);
  }
  await context.close();
});

/** True when the page itself scrolls sideways. */
const pageScrollsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

for (const width of [390, 320]) {
  test(`reflow at ${String(width)} px: the limits fit, and members are cards that fit`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: WEB_ORIGIN,
      viewport: { width, height: 800 },
    });
    const reader = await context.newPage();

    await signIn(reader, USERS.tier2.email);
    await reader.goto('/policies');
    const limits = reader.getByRole('table', { name: /^Refund limits, version \d+$/ });
    await expect(limits).toBeVisible();
    expect(await pageScrollsSideways(reader), '/policies scrolls sideways').toBe(false);
    const box = await limits.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? width), 'the limits fit').toBeLessThan(width);
    await expectNoSeriousViolations(reader);
    await context.clearCookies();

    await signIn(reader, USERS.admin.email);
    await reader.goto('/settings');
    const cards = reader
      .getByRole('list', { name: 'Members and their roles' })
      .getByRole('listitem');
    await expect(cards).toHaveCount(4);
    expect(await pageScrollsSideways(reader), '/settings scrolls sideways').toBe(false);
    for (const card of await cards.all()) {
      const place = await card.boundingBox();
      expect((place?.x ?? 0) + (place?.width ?? width), 'the card fits').toBeLessThan(width);
    }
    await tabTo(reader, reader.getByLabel(`New role for ${USERS.tier1.name}`));
    await expectNoSeriousViolations(reader);
    await context.close();
  });
}
