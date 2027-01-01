import AxeBuilder from '@axe-core/playwright';
import type { APIRequestContext, Browser, BrowserContext, Locator, Page } from '@playwright/test';

import {
  accountButton,
  askToSignOut,
  openAccountMenu,
  signOut,
  signOutQuestion,
} from './account-menu';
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
import { showPane } from './workspace-panes';

/**
 * UI milestone M11 on the production build (`next start`): the sidebar without a jump, the rail,
 * the drawer, the account menu and sign-out from each, the waiting count, the skip link and the
 * titles.
 */

type Choice = 'expanded' | 'rail';
type Theme = 'light' | 'dark';

const SIDEBAR_COOKIE = 'cl-sidebar';
const WIDTH: Readonly<Record<Choice, number>> = { expanded: 216, rail: 60 };
const NOT_CONFIRMED =
  'Result not known. The server did not confirm that you are signed out. Try again.';

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name });
const sidebar = (page: Page) => page.locator('[data-shell] > [data-nav-surface]');
const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Navigation' });
const runStatus = (page: Page) => page.getByRole('status', { name: 'Run status' });

async function harness(request: APIRequestContext, action: string, params: Record<string, string>) {
  const response = await request.get(`${HARNESS_URL}/${action}`, { params, timeout: 120_000 });
  expect(response.ok(), `harness ${action}`).toBe(true);
}

test.beforeEach(async ({ request }) => {
  await harness(request, 'reset', { scenarios: JOURNEY_SCENARIOS, history: 'true' });
});

async function newContext(
  browser: Browser,
  options: Parameters<Browser['newContext']>[0] & { choice?: Choice | null; theme?: Theme } = {},
): Promise<BrowserContext> {
  const { choice = null, theme, ...rest } = options;
  const context = await browser.newContext({
    baseURL: WEB_ORIGIN,
    reducedMotion: 'reduce',
    ...rest,
  });
  if (choice !== null) {
    await context.addCookies([{ name: SIDEBAR_COOKIE, value: choice, url: WEB_ORIGIN }]);
  }
  if (theme !== undefined) {
    await context.addCookies([{ name: 'cl-theme', value: theme, url: WEB_ORIGIN }]);
  }
  return context;
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
}

async function openCase(page: Page, externalRef: string): Promise<string> {
  await page.goto('/cases');
  await page.getByRole('link', { name: new RegExp(`^${externalRef}:`) }).click();
  await expect(page.getByTestId('investigation')).toBeVisible();
  return page.url();
}

async function ask(page: Page): Promise<void> {
  await page.getByLabel('Question for the agent').fill('Why is this case open?');
  await button(page, 'Investigate').click();
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
}

async function caseIdOf(page: Page, externalRef: string, status: string): Promise<string> {
  const response = await page.request.get(`/api/v1/cases?limit=100&status=${status}`);
  const { items } = (await response.json()) as { items: { id: string; externalRef: string }[] };
  const found = items.find((item) => item.externalRef === externalRef)?.id;
  if (found === undefined) throw new Error(`${externalRef} is not listed`);
  return found;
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

const sidebarWidth = async (page: Page) => (await sidebar(page).boundingBox())?.width ?? 0;

/** A tier 1 request above every tier 1 limit: it waits in the approvals queue. */
async function requestApproval(browser: Browser): Promise<void> {
  const context = await newContext(browser);
  const page = await context.newPage();
  await signIn(page, USERS.tier1.email);
  await openCase(page, JOURNEY_CASES.aboveLimit);
  await ask(page);
  await approveCard(page, 'Refund the full order');
  await expect(page.getByRole('status', { name: 'Action result' })).toHaveText(
    'Information: Waiting for approval: Refund 57.00 USD on order ORD-91C0D4. Nothing has run yet.',
  );
  await context.close();
}

test('the sidebar has the same width in the first painted frame as after loading, with and without a stored choice', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const signedIn = await newContext(browser);
  const first = await signedIn.newPage();
  await signIn(first, USERS.manager.email);
  const storageState = await signedIn.storageState();
  await signedIn.close();

  for (const choice of [null, 'expanded', 'rail'] as const) {
    for (const width of [1440, 1280, 1024]) {
      const expected = choice ?? (width >= 1360 ? 'expanded' : 'rail');
      const label = `${String(choice)} at ${String(width)} px`;
      const viewport = { width, height: 800 };

      // No script runs: what shows is the server's HTML and the stylesheet alone.
      const still = await newContext(browser, {
        choice,
        storageState,
        viewport,
        javaScriptEnabled: false,
      });
      const painted = await still.newPage();
      await painted.goto('/cases');
      expect(await sidebarWidth(painted), `${label}, first frame`).toBe(WIDTH[expected]);
      await expect(
        painted.getByRole('button', {
          name: expected === 'rail' ? 'Expand sidebar' : 'Collapse sidebar',
        }),
        `${label}, control name before hydration`,
      ).toBeVisible();
      await still.close();

      const live = await newContext(browser, { choice, storageState, viewport });
      const page = await live.newPage();
      await page.goto('/cases');
      await expect(mainNav(page).getByRole('link', { name: 'Cases' })).toBeVisible();
      expect(await sidebarWidth(page), `${label}, loaded`).toBe(WIDTH[expected]);
      await live.close();
    }
  }
});

test('a sidebar cookie that is not expanded or rail never reaches the page', async ({
  browser,
  request,
}) => {
  const context = await newContext(browser);
  const page = await context.newPage();
  await signIn(page, USERS.manager.email);
  const session = (await context.cookies())
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');
  await context.close();

  for (const value of ['drawer', 'Rail', 'x7collapsed', '"x7onfocus=alert(1)', 'rail%3B%20x7=1']) {
    const response = await request.get(`${WEB_ORIGIN}/cases`, {
      headers: { cookie: `${session}; ${SIDEBAR_COOKIE}=${value}` },
    });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html, value).toContain('data-shell=""');
    expect(html, value).not.toContain('data-sidebar');
    expect(html, value).not.toContain(value);
  }
});

test('the collapse control stores the choice, which wins after a reload, and keeps its name right', async ({
  browser,
}) => {
  const context = await newContext(browser, { viewport: { width: 1440, height: 800 } });
  const page = await context.newPage();
  await signIn(page, USERS.manager.email);
  expect(await sidebarWidth(page)).toBe(216);

  await button(page, 'Collapse sidebar').click();

  await expect.poll(() => sidebarWidth(page)).toBe(60);
  await expect(button(page, 'Expand sidebar')).toBeFocused();
  const stored = (await context.cookies()).find((cookie) => cookie.name === SIDEBAR_COOKIE);
  expect(stored).toMatchObject({ value: 'rail', path: '/', sameSite: 'Lax', secure: false });
  await page.reload();
  expect(await sidebarWidth(page)).toBe(60);

  await button(page, 'Expand sidebar').click();
  await expect.poll(() => sidebarWidth(page)).toBe(216);
  await signOut(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect((await context.cookies()).find((cookie) => cookie.name === SIDEBAR_COOKIE)?.value).toBe(
    'expanded',
  );
  await context.close();
});

test('"Skip to content" is the first stop on every page and moves focus to the main element', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const visit = async (page: Page, path: string) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip, path).toBeFocused();
    await expect(skip, path).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#content'), path).toBeFocused();
  };

  for (const width of [1440, 390]) {
    const context = await newContext(browser, { viewport: { width, height: 800 } });
    const page = await context.newPage();
    await visit(page, '/sign-in');
    await visit(page, '/');
    await signIn(page, USERS.manager.email);
    const closed = await caseIdOf(page, JOURNEY_CASES.closed, 'closed');
    for (const path of [
      '/cases',
      '/approvals',
      '/audit',
      '/policies',
      '/usage',
      `/cases/${closed}`,
      `/cases/${closed}/log`,
      '/no-such-page',
    ]) {
      await visit(page, path);
    }
    await context.clearCookies();
    await signIn(page, USERS.admin.email);
    await visit(page, '/settings');
    await context.close();
  }
});

test('in the rail, every link and control keeps its name, shown in a tooltip on focus that Escape closes', async ({
  browser,
}) => {
  const context = await newContext(browser, { viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await signIn(page, USERS.manager.email);
  expect(await sidebarWidth(page)).toBe(60);

  await page.getByRole('link', { name: 'Skip to content' }).focus();
  const names: string[] = [];
  for (const expected of [
    'Cases',
    'Approvals',
    'Policies',
    'Audit log',
    'Usage',
    'Expand sidebar',
    `Account: ${USERS.manager.name}, Manager`,
  ]) {
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    await expect(focused).toHaveAccessibleName(expected);
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toHaveText(expected);
    await expect(tooltip).toBeVisible();
    names.push(expected);
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    await expect(focused).toBeFocused();
  }
  expect(names).toHaveLength(7);
  await expect(mainNav(page).getByRole('link', { name: 'Cases' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await context.close();
});

test('the drawer takes focus, keeps it, gives it back, and closes every way', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await newContext(browser, { viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await signIn(page, USERS.manager.email);
  await expect(sidebar(page)).toBeHidden();
  const opener = button(page, 'Open navigation');
  const topBar = page.locator('[data-top-bar] > span');
  await expect(topBar).toHaveText('Cases');

  const open = async () => {
    await opener.click();
    await expect(drawer(page)).toBeVisible();
    await expect
      .poll(() => drawer(page).evaluate((d) => d.contains(document.activeElement)))
      .toBe(true);
  };

  await open();
  await expect(accountButton(page), 'the account menu needs no scrolling').toBeInViewport({
    ratio: 1,
  });
  for (let step = 0; step < 12; step++) {
    await page.keyboard.press('Tab');
    expect(await drawer(page).evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toHaveCount(0);
  await expect(opener).toBeFocused();

  await open();
  await button(drawer(page), 'Close navigation').click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(opener).toBeFocused();

  await open();
  await page.mouse.click(380, 400);
  await expect(drawer(page)).toHaveCount(0);
  await expect(opener).toBeFocused();

  await open();
  await drawer(page).getByRole('link', { name: 'Policies' }).click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible();
  await expect(topBar).toHaveText('Policies');

  await open();
  await page.setViewportSize({ width: 1100, height: 800 });
  // Closed, not only hidden: the stylesheet hides it a moment before React has closed it.
  await expect(page.locator('[role=dialog]')).toHaveCount(0);
  await expect(sidebar(page)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(drawer(page)).toHaveCount(0);

  const closed = await caseIdOf(page, JOURNEY_CASES.closed, 'closed');
  await page.goto(`/cases/${closed}`);
  await expect(topBar).toHaveText(JOURNEY_CASES.closed);
  await context.close();
});

for (const [where, width] of [
  ['the sidebar', 1440],
  ['the rail', 1280],
  ['the drawer', 390],
] as const) {
  test(`sign-out from ${where}: it always asks, an unknown result shows in the dialog, and Stay gives focus back`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await newContext(browser, { viewport: { width, height: 800 } });
    const page = await context.newPage();
    await signIn(page, USERS.tier2.email);
    await openCase(page, JOURNEY_CASES.lateDelivery);
    const fromDrawer = where === 'the drawer';
    const start = async () => {
      if (fromDrawer) await button(page, 'Open navigation').click();
      await askToSignOut(page);
    };
    const question = signOutQuestion(page);
    const lost = question.getByText('Text you have not sent will be lost.');
    const focusBack = fromDrawer ? button(page, 'Open navigation') : accountButton(page);

    await page.route('**/api/v1/auth/sign-out', (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'internal_error', message: 'x', requestId: crypto.randomUUID() } },
      }),
    );
    await start();
    await expect(button(question, 'Stay')).toBeFocused();
    await expect(lost).toHaveCount(0);
    await expectNoSeriousViolations(page, `${where}: question`);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(focusBack).toBeFocused();

    await start();
    await button(question, 'Sign out').click();
    const failure = question.getByRole('alert').filter({ hasText: NOT_CONFIRMED });
    await expect(failure).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(drawer(page)).toHaveCount(0);
    await expect(button(question, 'Try again')).toBeFocused();
    await expect(page.getByTestId('investigation')).toBeVisible();
    await expectNoSeriousViolations(page, `${where}: failure`);
    await button(question, 'Stay').click();
    await expect(question).toHaveCount(0);
    await expect(failure).toHaveCount(0);
    await expect(focusBack).toBeFocused();
    await page.unroute('**/api/v1/auth/sign-out');

    await showPane(page, 'Activity');
    await page.getByLabel('Question for the agent').fill('Unsent words');
    await start();
    await expect(lost).toBeVisible();
    await expect(button(question, 'Stay')).toBeFocused();
    await button(question, 'Stay').click();
    await expect(question).toHaveCount(0);
    await expect(focusBack).toBeFocused();
    await expect(page.getByLabel('Question for the agent')).toHaveValue('Unsent words');

    await start();
    await button(question, 'Sign out').click();
    await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);
    await expect(page).toHaveTitle('Sign in · CaseLens');
    await context.close();
  });
}

for (const [where, width] of [
  ['the sidebar', 1440],
  ['the rail', 1280],
  ['the drawer', 390],
] as const) {
  test(`when the person cannot be loaded, ${where} says so and still signs out`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await newContext(browser, { viewport: { width, height: 800 } });
    const page = await context.newPage();
    await signIn(page, USERS.tier2.email);
    let reads = 0;
    await page.route('**/api/v1/me', (route) => {
      reads++;
      return route.fulfill({
        status: 500,
        json: { error: { code: 'internal_error', message: 'x', requestId: crypto.randomUUID() } },
      });
    });
    await page.goto('/policies');
    const fromDrawer = where === 'the drawer';
    const place = fromDrawer ? drawer(page) : sidebar(page);
    const openPlace = async () => {
      if (fromDrawer) await button(page, 'Open navigation').click();
    };
    const account = place.getByRole('button', { name: 'Account', exact: true });

    await openPlace();
    const problem = place.getByText('The menu could not be loaded.');
    await expect(problem).toBeVisible({ timeout: 30_000 });
    await expect(account).toBeInViewport({ ratio: 1 });
    await expectNoSeriousViolations(page, `${where}: no person`);
    const fits = await place.evaluate((element) => element.scrollWidth <= element.clientWidth);
    expect(fits, `${where} does not scroll sideways`).toBe(true);

    const before = reads;
    await button(place, 'Try again').click();
    await expect.poll(() => reads).toBeGreaterThan(before);
    await expect(problem).toBeVisible({ timeout: 30_000 });

    const question = signOutQuestion(page);
    const askHere = async () => {
      await account.click();
      await page.getByRole('menuitem', { name: 'Sign out' }).click();
    };
    await askHere();
    await expect(button(question, 'Stay')).toBeFocused();
    await button(question, 'Stay').click();
    await expect(question).toHaveCount(0);
    await expect(fromDrawer ? button(page, 'Open navigation') : account).toBeFocused();

    await openPlace();
    await askHere();
    const sent = page.waitForRequest('**/api/v1/auth/sign-out');
    await button(question, 'Sign out').click();
    expect((await sent).method()).toBe('POST');
    await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);
    await context.close();
  });
}

test('the next person to sign in sees only their own links, role and count', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  await requestApproval(browser);
  const context = await newContext(browser, { viewport: { width: 1440, height: 800 } });
  const page = await context.newPage();
  const asked: string[] = [];
  page.on('request', (sent) => {
    const path = new URL(sent.url()).pathname;
    if (path.startsWith('/api/v1/approvals')) asked.push(path);
  });

  await signIn(page, USERS.manager.email);
  const approvals = mainNav(page).getByRole('link', { name: /^Approvals/ });
  await expect(approvals).toHaveAccessibleName('Approvals, 1 waiting');
  await expect(approvals.locator('[aria-hidden="true"]').last()).toHaveText('1');
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${USERS.manager.name}, Manager`);
  await expect(sidebar(page)).toContainText('Harbor Goods');
  expect(asked).toHaveLength(1);
  await page.waitForTimeout(12_000);
  expect(asked, 'the count is never polled').toHaveLength(1);

  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);
  asked.length = 0;
  await page.getByLabel('Email').fill(USERS.tier1.email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();

  await expect(mainNav(page).getByRole('link')).toHaveText(['Cases', 'Policies', 'Usage']);
  await expect(accountButton(page)).toHaveAccessibleName(
    `Account: ${USERS.tier1.name}, Tier 1 agent`,
  );
  await expect(page.getByText('Manager')).toHaveCount(0);
  expect(asked).toEqual([]);
  await context.close();
});

test('every route has its title, a case is named by its reference only, and sign-out leaves none of it', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const context = await newContext(browser);
  const page = await context.newPage();
  await page.goto('/sign-in');
  await expect(page).toHaveTitle('Sign in · CaseLens');
  await page.goto('/');
  await expect(page).toHaveTitle('CaseLens');
  await page.goto('/no-such-page');
  await expect(page).toHaveTitle('Page not found · CaseLens');

  await signIn(page, USERS.manager.email);
  for (const [path, title] of [
    ['/cases', 'Cases · CaseLens'],
    ['/approvals', 'Approvals · CaseLens'],
    ['/audit', 'Audit log · CaseLens'],
    ['/policies', 'Policies · CaseLens'],
    ['/usage', 'Usage · CaseLens'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page, path).toHaveTitle(title);
  }

  const open = await caseIdOf(page, JOURNEY_CASES.lateDelivery, 'open');
  const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
  const served = await (
    await request.get(`${WEB_ORIGIN}/cases/${open}`, { headers: { cookie } })
  ).text();
  expect(/<title>([^<]*)<\/title>/.exec(served)?.[1]).toBe('Case · CaseLens');

  await page.goto(`/cases/${open}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(JOURNEY_CASES.lateDelivery);
  await expect(page).toHaveTitle(`${JOURNEY_CASES.lateDelivery} · CaseLens`);
  const subject = (await page.getByRole('heading', { level: 1 }).textContent())?.split(': ')[1];
  expect(subject).toBeTruthy();
  expect(await page.title()).not.toContain(subject);
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('listitem'),
  ).toHaveText(['Cases', `/${JOURNEY_CASES.lateDelivery}`]);

  await page.getByRole('link', { name: 'Log and replay' }).click();
  await expect(page).toHaveTitle(`Log and replay: ${JOURNEY_CASES.lateDelivery} · CaseLens`);
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Cases' })
    .click();
  await expect(page).toHaveTitle('Cases · CaseLens');

  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);
  await expect(page).toHaveTitle('Sign in · CaseLens');
  await context.clearCookies();
  await signIn(page, USERS.admin.email);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page).toHaveTitle('Settings · CaseLens');
  await context.close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`the shell passes axe in the ${theme} theme: expanded, rail, drawer, menu and tooltip`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    await requestApproval(browser);

    const wide = await newContext(browser, { theme, viewport: { width: 1440, height: 800 } });
    const page = await wide.newPage();
    await signIn(page, USERS.manager.email);
    await expect(mainNav(page).getByRole('link', { name: 'Approvals, 1 waiting' })).toBeVisible();
    await expectNoSeriousViolations(page, 'expanded');
    await openAccountMenu(page);
    await expectNoSeriousViolations(page, 'account menu');
    await page.keyboard.press('Escape');
    await button(page, 'Collapse sidebar').click();
    await expect.poll(() => sidebarWidth(page)).toBe(60);
    await expectNoSeriousViolations(page, 'rail');
    await mainNav(page).getByRole('link', { name: 'Policies' }).focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await expectNoSeriousViolations(page, 'tooltip');
    await page.keyboard.press('Escape');
    await openAccountMenu(page);
    await expectNoSeriousViolations(page, 'account menu in the rail');
    await wide.close();

    const phone = await newContext(browser, { theme, viewport: { width: 390, height: 800 } });
    const small = await phone.newPage();
    await signIn(small, USERS.manager.email);
    await expectNoSeriousViolations(small, 'top bar');
    await button(small, 'Open navigation').click();
    await expect(drawer(small)).toBeVisible();
    await expectNoSeriousViolations(small, 'drawer');
    await openAccountMenu(small);
    await expectNoSeriousViolations(small, 'account menu in the drawer');
    await phone.close();
  });
}

test('the top bar never hides a focused element or a link target on a phone', async ({
  browser,
}) => {
  const context = await newContext(browser, { viewport: { width: 390, height: 500 } });
  const page = await context.newPage();
  await signIn(page, USERS.manager.email);
  const barBottom = async () => (await page.locator('[data-top-bar]').boundingBox())?.height ?? 0;

  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await page.keyboard.press('Enter');
  const main = await page.locator('main#content').boundingBox();
  expect(main?.y ?? -1).toBeGreaterThanOrEqual((await barBottom()) - 1);

  const links = page.getByRole('main').getByRole('link');
  const last = links.last();
  await last.focus();
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const box = await last.boundingBox();
  expect(box?.y ?? -1).toBeGreaterThanOrEqual((await barBottom()) - 1);
  await context.close();
});
