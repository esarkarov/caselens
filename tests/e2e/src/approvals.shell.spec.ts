import AxeBuilder from '@axe-core/playwright';
import type { Browser, Locator, Page } from '@playwright/test';

import { approveCard } from './approve-card';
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
 * The approvals page (M14) on the production build: its tabs with Back and reload, a reject with
 * the keyboard alone, axe in both themes, and reflow. The approve journey is in
 * `journeys.spec.ts`.
 */

const FULL_REFUND = 'Refund 57.00 USD on order ORD-91C0D4';

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name });
const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const waiting = (page: Page) => page.getByRole('list', { name: 'Pending approvals' });
const decision = (page: Page) => page.getByRole('status', { name: 'Decision result' });

test.beforeEach(async ({ request }) => {
  const reset = await request.get(`${HARNESS_URL}/reset`, {
    params: { scenarios: JOURNEY_SCENARIOS, history: 'false' },
    timeout: 120_000,
  });
  expect(reset.ok(), 'the harness reset the e2e database').toBe(true);
});

async function signedIn(
  browser: Browser,
  email: string,
  options: Parameters<Browser['newContext']>[0] = {},
  theme: 'light' | 'dark' = 'light',
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: WEB_ORIGIN,
    reducedMotion: 'reduce',
    ...options,
  });
  await context.addCookies([{ name: 'cl-theme', value: theme, url: WEB_ORIGIN }]);
  const page = await context.newPage();
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
  return page;
}

/** A tier 1 request above the tier 1 limit, which then waits in the queue. */
async function requestRefund(browser: Browser): Promise<void> {
  const page = await signedIn(browser, USERS.tier1.email);
  await page.getByRole('link', { name: new RegExp(`^${JOURNEY_CASES.aboveLimit}:`) }).click();
  await page.getByLabel('Question for the agent').fill('Can we refund the broken lamp?');
  await button(page, 'Investigate').click();
  await expect(page.getByRole('status', { name: 'Run status' })).toHaveText(
    'Ready for you to review',
    { timeout: 30_000 },
  );
  await approveCard(page, 'Refund the full order');
  await expect(page.getByRole('status', { name: 'Action result' })).toHaveText(
    `Information: Waiting for approval: ${FULL_REFUND}. Nothing has run yet.`,
  );
  await page.context().close();
}

async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 40; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'reached with the Tab key').toBeFocused();
}

async function expectNoSeriousViolations(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`);
  expect(serious, where).toEqual([]);
}

test('a reject with the keyboard alone, then its tab with reload and Back', async ({ browser }) => {
  await requestRefund(browser);
  const page = await signedIn(browser, USERS.manager.email);
  await page.goto('/approvals');
  await tabTo(page, button(waiting(page), `Reject…: ${FULL_REFUND}`));
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Reject this refund?' });
  const reason = dialog.getByLabel('Reason');
  await expect(reason).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button(waiting(page), `Reject…: ${FULL_REFUND}`)).toBeFocused();

  await page.keyboard.press('Enter');
  await tabTo(page, button(dialog, 'Reject refund'));
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Enter a reason before you reject.');
  await expect(reason).toBeFocused();
  await page.keyboard.type('The photos show an older crack.');
  await tabTo(page, button(dialog, 'Reject refund'));
  await page.keyboard.press('Enter');
  await expect(decision(page)).toContainText('Rejected. Nothing ran.');
  await expect(decision(page)).toBeFocused();
  await expect(page.getByRole('status', { name: 'Queue' })).toHaveText(
    "No request is waiting. Requests over an agent's limit appear here.",
  );
  await expect(decision(page)).toBeFocused();

  await tab(page, 'Waiting').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/\/approvals\?status=approved$/);
  await expect(tab(page, 'Approved')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/\/approvals\?status=rejected$/);
  const rejected = page.getByRole('list', { name: 'Rejected requests' });
  await expect(rejected).toContainText('The photos show an older crack.');
  await expect(rejected).toContainText(USERS.manager.name);

  await page.reload();
  await expect(tab(page, 'Rejected')).toHaveAttribute('aria-selected', 'true');
  await expect(rejected).toContainText('Rejected. Nothing ran.');
  await page.goBack();
  await expect(tab(page, 'Approved')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/^No request was approved yet\./)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/approvals$/);
  await expect(tab(page, 'Waiting')).toHaveAttribute('aria-selected', 'true');
  await page.context().close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`every tab, a dialog error and a decided request pass axe in the ${theme} theme`, async ({
    browser,
  }) => {
    await requestRefund(browser);
    const page = await signedIn(browser, USERS.tier2.email, {}, theme);
    await page.goto('/approvals');
    await expect(waiting(page)).toBeVisible();
    await expectNoSeriousViolations(page, 'waiting');
    await button(page, `Reject…: ${FULL_REFUND}`).click();
    const dialog = page.getByRole('dialog', { name: 'Reject this refund?' });
    await button(dialog, 'Reject refund').click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expectNoSeriousViolations(page, 'reject dialog with its error');
    await page.keyboard.press('Escape');

    await button(page, `Approve refund: ${FULL_REFUND}`).click();
    await button(page.getByRole('dialog'), 'Approve refund').click();
    await expect(decision(page)).toContainText('Approved. The server ran the action.');
    await expect(decision(page)).toBeFocused();
    await expectNoSeriousViolations(page, 'empty queue with a result');
    for (const name of ['Approved', 'Rejected', 'Expired']) {
      await tab(page, name).click();
      await expect(page.getByRole('status', { name: 'Queue' })).toBeVisible();
      await expectNoSeriousViolations(page, name);
    }
    await page.context().close();
  });
}

for (const { name, options } of [
  { name: '390 px', options: { viewport: { width: 390, height: 844 } } },
  { name: '320 px', options: { viewport: { width: 320, height: 800 } } },
  {
    name: '1280 px at 200 % zoom',
    options: { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  },
]) {
  test(`a waiting request and its dialogs need no sideways scroll at ${name}`, async ({
    browser,
  }) => {
    await requestRefund(browser);
    const page = await signedIn(browser, USERS.manager.email, options);
    await page.goto('/approvals');
    const sideways = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    await expect(waiting(page)).toBeVisible();
    expect(await sideways(), 'waiting').toBe(0);
    const times = waiting(page).locator('time');
    await expect(times).toHaveCount(2);
    for (const time of await times.all()) {
      await expect(time).toHaveText(/ UTC$/);
      const lines = await time.evaluate((element) => element.getClientRects().length);
      expect(lines, 'a date with its UTC is on one line').toBe(1);
    }
    await expect(
      button(page, 'Open navigation. Approvals, 1 waiting'),
      'the menu button says that something waits',
    ).toBeVisible();
    for (const [opener, title] of [
      [`Approve refund: ${FULL_REFUND}`, `${FULL_REFUND}?`],
      [`Reject…: ${FULL_REFUND}`, 'Reject this refund?'],
    ] as const) {
      await button(page, opener).click();
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      expect(
        await dialog.evaluate((element) => element.scrollWidth - element.clientWidth),
        title,
      ).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
    await page.context().close();
  });
}

/** How far a tab and its focus ring reach past the visible part of the list; 0 when it is whole. */
const cutOff = (of: Locator) =>
  of.evaluate((element) => {
    const RING = 5;
    const list = element.parentElement?.getBoundingClientRect();
    const own = element.getBoundingClientRect();
    if (list === undefined) throw new Error('The tab has no list');
    return Math.round(Math.max(0, list.left - own.left + RING, own.right + RING - list.right));
  });

const box = async (of: Locator) => {
  const found = await of.boundingBox();
  if (found === null) throw new Error('Not on the page');
  return found;
};

test('at 320 px every tab is whole; with larger text the chosen and the focused one are', async ({
  browser,
}) => {
  const page = await signedIn(browser, USERS.manager.email, {
    viewport: { width: 320, height: 800 },
  });
  await page.goto('/approvals?status=expired');
  await expect(page.getByRole('status', { name: 'Queue' })).toBeVisible();
  for (const name of ['Waiting', 'Approved', 'Rejected', 'Expired']) {
    expect(await cutOff(tab(page, name)), name).toBe(0);
  }

  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('[role=tab] { font-size: 30px; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  await tab(page, 'Expired').focus();
  for (const name of ['Rejected', 'Approved', 'Waiting', 'Expired']) {
    await page.keyboard.press('ArrowLeft');
    await expect(tab(page, name)).toBeFocused();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    expect(await cutOff(tab(page, name)), `${name}, larger`).toBe(0);
  }
  await page.context().close();
});

test('dialog buttons stand on the right, or below each other in full width', async ({
  browser,
}) => {
  await requestRefund(browser);
  const page = await signedIn(browser, USERS.manager.email);
  await page.goto('/approvals');
  await button(page, `Reject…: ${FULL_REFUND}`).click();
  const dialog = page.getByRole('dialog', { name: 'Reject this refund?' });
  const cancel = button(dialog, 'Cancel');
  const confirm = button(dialog, 'Reject refund');
  const right = async () => {
    const field = await box(dialog.getByLabel('Reason'));
    const last = await box(confirm);
    return Math.abs(field.x + field.width - last.x - last.width);
  };

  expect(await right()).toBeLessThan(1);
  expect((await box(cancel)).y).toBe((await box(confirm)).y);

  await page.setViewportSize({ width: 240, height: 800 });
  const [first, second, field] = [
    await box(cancel),
    await box(confirm),
    await box(dialog.getByLabel('Reason')),
  ];
  expect(second.y).toBeGreaterThan(first.y);
  expect(Math.abs(first.width - field.width)).toBeLessThan(1);
  expect(Math.abs(second.width - field.width)).toBeLessThan(1);
  await page.context().close();
});
