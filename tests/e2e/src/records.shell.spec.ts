import AxeBuilder from '@axe-core/playwright';
import type { Browser, Locator, Page } from '@playwright/test';

import { inventUsage } from './invented-usage';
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
 * The audit log, the replay, the settings and usage (M16) on the production build: each with the
 * keyboard alone, axe in both themes, reflow, and what a reload and Back find again.
 */

const button = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name, exact: true });
const currentStep = (page: Page) => page.getByRole('status', { name: 'Current step' });
const chart = (page: Page) => page.getByRole('img', { name: /^Bar chart of the estimated cost/ });

test.beforeEach(async ({ request }) => {
  const reset = await request.get(`${HARNESS_URL}/reset`, {
    params: { scenarios: JOURNEY_SCENARIOS, history: 'true' },
    timeout: 120_000,
  });
  expect(reset.ok(), 'the harness reset the e2e database').toBe(true);
});

async function openPage(
  browser: Browser,
  options: Parameters<Browser['newContext']>[0] = {},
  theme: 'light' | 'dark' = 'light',
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: WEB_ORIGIN,
    reducedMotion: 'reduce',
    ...options,
  });
  await context.addCookies([{ name: 'cl-theme', value: theme, url: WEB_ORIGIN }]);
  return context.newPage();
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
}

async function closedLog(page: Page): Promise<string> {
  const response = await page.request.get('/api/v1/cases?limit=100&status=closed');
  const { items } = (await response.json()) as { items: { id: string; externalRef: string }[] };
  const found = items.find((item) => item.externalRef === JOURNEY_CASES.closed)?.id;
  if (found === undefined) throw new Error('The closed case is not listed');
  return `/cases/${found}/log`;
}

async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 60; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'reached with the Tab key').toBeFocused();
}

const takesFocus = (area: Locator) =>
  area.evaluate((element: HTMLElement) => {
    element.focus();
    return element.tabIndex === 0 && document.activeElement === element;
  });

/**
 * axe takes everything in a disabled `fieldset` as impossible to focus, which holds for its
 * controls and not for a scroll area with a tab stop, as in the replay. So the browser is asked.
 */
async function expectNoSeriousViolations(page: Page, where: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  for (const violation of results.violations) {
    if (violation.id !== 'scrollable-region-focusable') continue;
    for (const node of [...violation.nodes]) {
      if (await takesFocus(page.locator(`fieldset ${node.target.join(' ')}`))) {
        violation.nodes.splice(violation.nodes.indexOf(node), 1);
      }
    }
  }
  const serious = results.violations
    .filter(({ nodes }) => nodes.length > 0)
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
    );
  expect(serious, where).toEqual([]);
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('the audit log with the keyboard alone: filter, reload, Back, technical details', async ({
  browser,
}) => {
  const page = await openPage(browser);
  await signIn(page, USERS.manager.email);
  await page.goto('/audit');
  const entries = page.getByRole('table', { name: 'Audit entries of the organization' });
  await expect(entries).toBeVisible();

  await tabTo(page, page.getByLabel('What'));
  await page.keyboard.type('Approval granted');
  await tabTo(page, button(page, 'Apply filters'));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/audit\?type=approval\.approved$/);
  await expect(page.getByRole('status', { name: 'Audit log' })).toBeFocused();
  await expect(entries.getByRole('rowheader')).toHaveText(['Approval granted']);

  await page.reload();
  await expect(entries.getByRole('rowheader')).toHaveText(['Approval granted']);
  await expect(page.getByRole('list', { name: 'Active filters' })).toContainText(
    'What: Approval granted.',
  );
  const ids = entries.getByText('Technical details');
  await expect(entries.getByText(/^Request/)).toBeHidden();
  await tabTo(page, ids);
  await page.keyboard.press('Enter');
  await expect(entries.getByText(/^Request/)).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/audit$/);
  await expect.poll(() => entries.getByRole('rowheader').count()).toBeGreaterThan(1);
  await page.context().close();
});

test('the replay with the keyboard alone: decisions, reload, Back, and nothing to send', async ({
  browser,
}) => {
  const page = await openPage(browser);
  await signIn(page, USERS.manager.email);
  const log = await closedLog(page);
  const written: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') written.push(new URL(request.url()).pathname);
  });
  await page.goto(log);
  await expect(currentStep(page)).toContainText('Step 1 of');
  await expect(page.getByRole('region', { name: 'Run 1' })).toContainText(
    'Ready for a person to review',
  );

  const next = button(page, 'Next decision');
  const previous = button(page, 'Previous decision');
  await expect(previous).toHaveAccessibleDescription('No person decided anything earlier.');
  await tabTo(page, next);
  await page.keyboard.press('Enter');
  await expect(currentStep(page)).toContainText('Requested, and the server asked for approval');
  const heading = page.getByRole('heading', { level: 1 });
  const toTheEndOfTheReplay = () =>
    page.getByRole('status', { name: 'Log' }).evaluate((line) => {
      line.scrollIntoView({ block: 'end' });
    });
  await toTheEndOfTheReplay();
  await page.keyboard.press('Enter');
  await expect(currentStep(page)).toContainText(`${USERS.tier2.name} (person). Approved:`);
  await expect(next).toBeFocused();
  await expect(next).toHaveAccessibleDescription('No person decided anything later.');
  const chosen = await currentStep(page).textContent();

  await page.reload();
  await expect(currentStep(page)).toHaveText(chosen ?? '');
  await expect(page.locator('[aria-current=step]')).toContainText('Approved:');
  await toTheEndOfTheReplay();
  await expect(heading).not.toBeInViewport();
  await page.goBack();
  await expect(currentStep(page)).toContainText('Requested, and the server asked for approval');
  // After a reload, Back ends at the top of the page (B138). Only then does a scroll last.
  await expect(heading).toBeInViewport();

  await toTheEndOfTheReplay();
  await expect(heading).not.toBeInViewport();
  await expect(page.getByText(/^Read-only replay\./)).toBeInViewport();
  const view = page.getByRole('group', { name: 'Case view at this step' });
  for (const control of await view.locator('button, input, select, textarea').all()) {
    await expect(control).toBeDisabled();
  }
  expect(written.filter((path) => !path.endsWith('/session'))).toEqual([]);
  await page.context().close();
});

test('on a phone the steps and the view are two tabs, and a step opens the view', async ({
  browser,
}) => {
  const page = await openPage(browser, { viewport: { width: 390, height: 800 } });
  await signIn(page, USERS.manager.email);
  await page.goto(await closedLog(page));
  await expect(page.getByRole('tab', { name: 'Steps', selected: true })).toBeVisible();
  await tabTo(page, page.getByRole('button', { name: /^Published the case view/ }));
  await page.keyboard.press('Enter');

  await expect(page.getByRole('tab', { name: 'View', selected: true })).toBeVisible();
  await expect(currentStep(page)).toBeFocused();
  await expect(currentStep(page)).toBeInViewport();
  await expect(page.getByText(/^Read-only replay\./)).toBeInViewport();
  await page.context().close();
});

test('settings with the keyboard alone: a role needs a choice, and Cancel sends nothing', async ({
  browser,
}) => {
  const page = await openPage(browser);
  await signIn(page, USERS.admin.email);
  await page.goto('/settings');
  const change = button(page, `Change role: ${USERS.tier1.name}`);
  await expect(change).toHaveAccessibleDescription('Choose another role first.');
  await tabTo(page, page.getByLabel(`New role for ${USERS.tier1.name}`));
  await page.keyboard.type('Manager');
  await page.keyboard.press('Tab');
  await expect(change).toBeFocused();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(
    `Change ${USERS.tier1.name} from Tier 1 agent to Manager? The new role applies from their next request.`,
  );
  await expect(button(dialog, 'Cancel')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(change).toBeFocused();

  const roles = page.getByRole('table', { name: 'What each role can do' });
  await expect(roles.getByRole('row', { name: /^Refund an order/ })).toContainText('Up to 50.00');
  await page.context().close();
});

test('usage draws the cost of each day without an inline style, and the table has its numbers', async ({
  browser,
}) => {
  const page = await openPage(browser);
  await inventUsage(page);
  await signIn(page, USERS.manager.email);
  await page.goto('/usage');

  await expect(chart(page)).toHaveAccessibleName(/Highest: 0\.40 USD on /);
  await expect(chart(page).locator('rect')).toHaveCount(5);
  expect(await page.locator('main [style]').count()).toBe(0);
  const table = page.getByRole('table', { name: 'Usage per person and UTC day' });
  await expect(table.getByRole('row').filter({ hasText: 'Day total' })).toHaveCount(3);
  await expect(table.getByRole('row').filter({ hasText: '0.40 USD' })).toHaveCount(1);

  await tabTo(page, page.getByLabel('First day (UTC)'));
  await tabTo(page, button(page, 'Show usage'));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status', { name: 'Usage' })).toBeFocused();
  await page.context().close();
});

test('usage says why it does not ask for the days, and focuses the wrong field', async ({
  browser,
}) => {
  const page = await openPage(browser);
  await inventUsage(page);
  await signIn(page, USERS.manager.email);
  await page.goto('/usage');
  await expect(chart(page)).toBeVisible();
  const asked: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/usage') asked.push(request.url());
  });
  const last = page.getByLabel('Last day (UTC, included)');

  await page.getByLabel('First day (UTC)').fill('2026-12-10');
  await last.fill('2026-12-01');
  await button(page, 'Show usage').click();

  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    'The last day must be the first day or later.',
  );
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-invalid', 'true');
  await expectNoSeriousViolations(page, 'a refused range');
  expect(asked).toEqual([]);
  await page.context().close();
});

test('the browser refuses an audit filter above the year 9999', async ({ browser }) => {
  const page = await openPage(browser);
  await signIn(page, USERS.manager.email);
  await page.goto('/audit');
  await expect(
    page.getByRole('table', { name: 'Audit entries of the organization' }),
  ).toBeVisible();
  const from = page.getByLabel('From (UTC)');

  await from.evaluate((field: HTMLInputElement) => {
    field.value = '10000-01-01T00:00';
  });
  await button(page, 'Apply filters').click();

  await expect(from).toBeFocused();
  expect(
    await from.evaluate((field: HTMLInputElement) => ({
      tooLate: field.validity.rangeOverflow,
      hasReason: field.validationMessage !== '',
    })),
  ).toEqual({ tooLate: true, hasReason: true });
  await expect(page).toHaveURL(/\/audit$/);
  await page.context().close();
});

/** Opens each page of the records, as a manager and then as an administrator. */
async function visitRecords(page: Page, check: (where: string) => Promise<void>): Promise<void> {
  await inventUsage(page);
  await signIn(page, USERS.manager.email);
  const log = await closedLog(page);
  await page.goto('/audit');
  await expect(page.getByText('Approval granted').last()).toBeVisible();
  await check('audit');
  await page.goto(log);
  await expect(page.getByRole('region', { name: 'Run 1' })).toBeVisible();
  await check('replay, the steps');
  await page.getByRole('button', { name: /^Published the case view/ }).click();
  await expect(page.getByRole('group', { name: 'Case view at this step' })).toBeVisible();
  await check('replay, the view');
  await page.goto('/usage');
  await expect(chart(page)).toBeVisible();
  await check('usage');
  await page.goto('about:blank');
  await page.context().clearCookies({ name: /^(?!cl-theme$)/ });
  await signIn(page, USERS.admin.email);
  await page.goto('/settings');
  await expect(page.getByText('Up to 50.00')).toBeVisible();
  await check('settings');
}

for (const theme of ['light', 'dark'] as const) {
  test(`audit, replay, settings and usage have no serious axe violation in ${theme}`, async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    for (const width of [1440, 390]) {
      const page = await openPage(browser, { viewport: { width, height: 900 } }, theme);
      await visitRecords(page, (where) =>
        expectNoSeriousViolations(page, `${where}, ${String(width)} px`),
      );
      await page.context().close();
    }
  });
}

for (const { name, options } of [
  { name: '320 px', options: { viewport: { width: 320, height: 800 } } },
  { name: '760 px', options: { viewport: { width: 760, height: 800 } } },
  { name: '1024 px', options: { viewport: { width: 1024, height: 800 } } },
  {
    name: '1280 px at 200 % zoom',
    options: { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  },
]) {
  test(`audit, replay, settings and usage need no sideways scroll at ${name}`, async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const page = await openPage(browser, options);
    await visitRecords(page, async (where) => {
      expect(await sidewaysScroll(page), where).toBe(0);
    });
    await page.context().close();
  });
}

test('the audit filters stay inside a 320 px page with wider and larger text', async ({
  browser,
}) => {
  const page = await openPage(browser, { viewport: { width: 320, height: 800 } });
  await signIn(page, USERS.manager.email);
  for (const [text, css] of [
    ['wider', 'main * { letter-spacing: 0.12em; word-spacing: 0.16em; line-height: 1.5; }'],
    ['larger', 'html { font-size: 200%; }'],
  ] as const) {
    await page.goto('/audit');
    await expect(page.getByLabel('What')).toBeVisible();
    await page.evaluate((rules) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(rules);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }, css);
    expect(await sidewaysScroll(page), text).toBe(0);
  }
  await page.context().close();
});

test('the audit filters and their buttons share a row where there is space', async ({
  browser,
}) => {
  const page = await openPage(browser, { viewport: { width: 1440, height: 900 } });
  await signIn(page, USERS.manager.email);
  await page.goto('/audit');
  const bottomOf = async (of: Locator) => {
    const box = await of.boundingBox();
    if (box === null) throw new Error('Not on the page');
    return box.y + box.height;
  };
  const field = page.getByLabel('Before (UTC)');
  await expect(field).toBeVisible();
  const row = await bottomOf(field);

  expect(Math.abs((await bottomOf(button(page, 'Apply filters'))) - row)).toBeLessThan(2);
  expect(Math.abs((await bottomOf(button(page, 'Clear filters'))) - row)).toBeLessThan(2);

  await page.setViewportSize({ width: 820, height: 900 });
  expect(await bottomOf(button(page, 'Apply filters'))).toBeGreaterThan(await bottomOf(field));
  await page.context().close();
});

test('the buttons and disclosures of the records are at least 24 px high', async ({ browser }) => {
  const page = await openPage(browser, { viewport: { width: 1440, height: 900 } });
  await signIn(page, USERS.manager.email);
  const tooLow = () =>
    page
      .locator('main :is(button, summary):visible')
      .evaluateAll((controls) =>
        controls
          .filter((control) => control.getBoundingClientRect().height < 24)
          .map((control) => control.textContent),
      );
  const log = await closedLog(page);
  await page.goto('/audit');
  await expect(page.getByRole('button', { name: 'Only this case' }).first()).toBeVisible();
  expect(await tooLow(), 'audit').toEqual([]);
  await page.goto(log);
  await expect(page.getByRole('region', { name: 'Run 1' })).toBeVisible();
  expect(await tooLow(), 'log').toEqual([]);
  await page.context().close();
});
