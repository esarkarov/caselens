import AxeBuilder from '@axe-core/playwright';
import type { Browser, Locator, Page } from '@playwright/test';

import { accountButton, signOut } from './account-menu';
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
 * The case queue, the policies and sign-in (M15) on the production build: sign-in with the
 * keyboard alone and from an address that is not accepted, the switch with reload and Back, what
 * sign-out leaves, axe in both themes, and reflow.
 */

const button = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name, exact: true });
const queue = (page: Page, name = 'Cases') => page.getByRole('table', { name, exact: true });
const assignedToMe = (page: Page) => page.getByRole('switch', { name: 'Assigned to me' });
const problem = (page: Page) => page.getByRole('main').getByRole('alert');

test.beforeEach(async ({ request }) => {
  const reset = await request.get(`${HARNESS_URL}/reset`, {
    params: { scenarios: JOURNEY_SCENARIOS, history: 'false' },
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

async function expectNoSeriousViolations(page: Page, where: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
    );
  expect(serious, where).toEqual([]);
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('a person signs in with the keyboard alone, after a wrong password', async ({ browser }) => {
  const page = await openPage(browser);
  await page.goto('/sign-in');
  await page.getByLabel('Email').focus();
  await page.keyboard.type(USERS.tier2.email);
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Password')).toBeFocused();
  await page.keyboard.type('not-the-password');
  await page.keyboard.press('Tab');
  await expect(button(page, 'Show password')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByLabel('Password')).toHaveAttribute('type', 'text');
  await expect(button(page, 'Hide password')).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(button(page, 'Sign in')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(problem(page)).toHaveText('Error: Email or password is not correct.');
  await expect(page.getByLabel('Password')).toBeFocused();
  await expect(page.getByLabel('Password')).toHaveValue('');
  await expect(page.getByLabel('Email')).toHaveValue(USERS.tier2.email);
  await page.keyboard.type(SEED_PASSWORD);
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
  await expect(accountButton(page)).toHaveAccessibleName(
    `Account: ${USERS.tier2.name}, Tier 2 agent`,
  );
  await page.context().close();
});

/**
 * Opens sign-in while every script waits, and fills both fields as a password manager does before
 * React is ready. `load` lets the scripts through.
 */
async function fillBeforeReact(page: Page): Promise<{ readonly load: () => void }> {
  const held = Promise.withResolvers<undefined>();
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await held.promise;
    await route.continue();
  });
  await page.goto('/sign-in', { waitUntil: 'commit' });
  await page.getByLabel('Email').fill(USERS.tier2.email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  return {
    load: () => {
      held.resolve(undefined);
    },
  };
}

// The two tests compare inside the test, so that a failure prints no password.
test('sign-in keeps and sends what was filled in before the scripts came', async ({ browser }) => {
  const page = await openPage(browser);
  const { load } = await fillBeforeReact(page);
  const bothKept = async () =>
    (await page.getByLabel('Email').inputValue()) === USERS.tier2.email &&
    (await page.getByLabel('Password').inputValue()) === SEED_PASSWORD;
  expect(await bothKept()).toBe(true);

  load();
  // The button does something only once React is ready, and it draws the form again.
  await expect(async () => {
    await button(page, 'Show password').click({ timeout: 1_000 });
    await expect(button(page, 'Hide password')).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 15_000 });
  expect(await bothKept(), 'both fields are as they were filled').toBe(true);

  const request = page.waitForRequest((sent) => sent.url().endsWith('/sign-in/email'));
  await button(page, 'Sign in').click();
  const body = (await request).postDataJSON() as { email?: string; password?: string };
  expect(body.email === USERS.tier2.email, 'the request has the email').toBe(true);
  expect(body.password === SEED_PASSWORD, 'the request has the password').toBe(true);
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
  await page.context().close();
});

test('sign-in sent before the scripts came puts nothing in the address', async ({ browser }) => {
  const page = await openPage(browser);
  const addresses: string[] = [];
  page.on('request', (sent) => addresses.push(sent.url()));
  const { load } = await fillBeforeReact(page);

  const again = page.waitForRequest((sent) => sent.isNavigationRequest());
  await button(page, 'Sign in').click();
  expect((await again).method()).toBe('GET');
  load();
  await expect(page.getByLabel('Email')).toHaveValue('');

  const documents = addresses.filter((address) => new URL(address).pathname === '/sign-in');
  expect(documents.length).toBeGreaterThan(1);
  expect(documents.map((address) => new URL(address).search === '')).not.toContain(false);
  const holds = (text: string) =>
    addresses.some(
      (address) => address.includes(text) || address.includes(encodeURIComponent(text)),
    );
  expect(holds(SEED_PASSWORD), 'the password is in an address').toBe(false);
  expect(holds(USERS.tier2.email), 'the email is in an address').toBe(false);
  await page.context().close();
});

test('sign-in from an address that is not accepted names that address, and nobody is signed in', async ({
  browser,
}) => {
  const elsewhere = WEB_ORIGIN.replace('127.0.0.1', 'localhost');
  const page = await openPage(browser, { baseURL: elsewhere });
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(USERS.tier2.email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  const refused = page.waitForResponse((response) => response.url().endsWith('/sign-in/email'));
  await button(page, 'Sign in').click();

  expect((await refused).status()).toBe(403);
  await expect(problem(page)).toHaveText(
    `Error: Sign-in is not accepted from this address: ${elsewhere}. Open CaseLens at the address you were given.`,
  );
  await expect(problem(page)).toBeFocused();
  await expect(page.getByText(new URL(WEB_ORIGIN).host)).toHaveCount(0);
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);
  await expectNoSeriousViolations(page, 'an address that is not accepted');
  await page.context().close();
});

test('the switch survives a reload, and Back from a case; sign-out leaves nothing of the queue', async ({
  browser,
}) => {
  const page = await openPage(browser);
  await signIn(page, USERS.tier2.email);
  await expect(queue(page)).toContainText('Unassigned');
  await assignedToMe(page).click();
  const mine = queue(page, 'Cases assigned to you');
  await expect(mine.getByRole('link')).toHaveCount(2);
  await page.reload();
  await expect(assignedToMe(page)).toBeChecked();
  await expect(mine.getByRole('link')).toHaveCount(2);

  await mine.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/cases\/[^/?]+$/);
  await expect(page.getByTestId('investigation')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/cases\?assigned=me$/);
  await expect(assignedToMe(page)).toBeChecked();
  await expect(mine.getByRole('link')).toHaveCount(2);

  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);
  await expect(page.getByText('You are signed out.')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByText(/HG-\d{4}/)).toHaveCount(0);
  await expect(page.getByText(USERS.tier2.name)).toHaveCount(0);
  const kept = await page.evaluate(() => ({
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
  }));
  for (const personal of [USERS.tier2.name, USERS.tier2.email, SEED_PASSWORD]) {
    expect(JSON.stringify(kept)).not.toContain(personal);
  }
  await page.context().close();
});

test('the text of a row can be selected, and a row has one link', async ({ browser }) => {
  const page = await openPage(browser);
  await signIn(page, USERS.manager.email);
  const row = queue(page).getByRole('row').filter({ hasText: JOURNEY_CASES.lateDelivery });
  await expect(row.getByRole('link')).toHaveCount(1);
  await row.getByText(JOURNEY_CASES.lateDelivery, { exact: true }).click({ clickCount: 3 });

  expect(await page.evaluate(() => globalThis.getSelection()?.toString())).toContain(
    JOURNEY_CASES.lateDelivery,
  );
  await expect(page).toHaveURL(/\/cases$/);
  await page.context().close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`queue, policies and sign-in have no serious axe violation in ${theme}`, async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    for (const width of [1440, 390]) {
      const page = await openPage(browser, { viewport: { width, height: 900 } }, theme);
      await page.goto('/sign-in?reason=ended');
      await expectNoSeriousViolations(page, `sign-in, ${String(width)} px`);
      await page.getByLabel('Email').fill(USERS.manager.email);
      await page.getByLabel('Password').fill('not-the-password');
      await button(page, 'Sign in').click();
      await expect(problem(page)).toBeVisible();
      await expectNoSeriousViolations(page, `a wrong password, ${String(width)} px`);

      await signIn(page, USERS.manager.email);
      await expect(page.getByRole('main').getByRole('link').first()).toBeVisible();
      await expectNoSeriousViolations(page, `queue, ${String(width)} px`);
      await page.goto('/policies');
      await expect(page.getByRole('group', { name: 'Policy' })).toBeVisible();
      await expectNoSeriousViolations(page, `policies, ${String(width)} px`);
      await page.context().close();
    }
  });
}

for (const { name, options } of [
  { name: '320 px', options: { viewport: { width: 320, height: 800 } } },
  { name: '759 px', options: { viewport: { width: 759, height: 800 } } },
  { name: '760 px', options: { viewport: { width: 760, height: 800 } } },
  { name: '1024 px', options: { viewport: { width: 1024, height: 800 } } },
  {
    name: '1280 px at 200 % zoom',
    options: { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  },
]) {
  test(`queue, policies and sign-in need no sideways scroll at ${name}`, async ({ browser }) => {
    const page = await openPage(browser, options);
    await page.goto('/sign-in?reason=ended');
    await expect(button(page, 'Sign in')).toBeVisible();
    expect(await sidewaysScroll(page), 'sign-in').toBe(0);

    await signIn(page, USERS.manager.email);
    const cases = page
      .getByRole('main')
      .getByRole(options.viewport.width < 760 ? 'list' : 'table', { name: 'Cases', exact: true });
    await expect(cases.getByRole('link')).toHaveCount(6);
    await expect(cases.locator('time')).toHaveCount(0);
    expect(await sidewaysScroll(page), 'queue').toBe(0);

    await page.goto('/policies');
    await expect(page.getByRole('group', { name: 'Policy' })).toBeVisible();
    expect(await sidewaysScroll(page), 'policies').toBe(0);
    await page.context().close();
  });
}
