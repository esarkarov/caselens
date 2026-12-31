import AxeBuilder from '@axe-core/playwright';
import type { APIRequestContext, Browser, BrowserContext, Locator, Page } from '@playwright/test';

import { chooseTheme, signOut, themeChecked } from './account-menu';
import { approveCard } from './approve-card';
import { fontFaults } from './font-faults';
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
 * Design-system milestone M10 on the production build (`next start`): the theme's first frame,
 * the `cl-theme` cookie, the self-hosted fonts, axe in both themes, reflow and forced colours.
 */

type Theme = 'light' | 'dark';

const THEME_COOKIE = 'cl-theme';
const SHEET: Readonly<Record<Theme, string>> = {
  light: 'rgb(255, 255, 255)',
  dark: 'rgb(19, 32, 30)',
};
const ONE_YEAR_SECONDS = 31_536_000;

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name });
const runStatus = (page: Page) => page.getByRole('status', { name: 'Run status' });
const sheet = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const pageScrollsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

async function harness(request: APIRequestContext, action: string, params: Record<string, string>) {
  const response = await request.get(`${HARNESS_URL}/${action}`, { params, timeout: 120_000 });
  expect(response.ok(), `harness ${action}`).toBe(true);
}

test.beforeEach(async ({ request }) => {
  await harness(request, 'reset', { scenarios: JOURNEY_SCENARIOS, history: 'true' });
});

async function themedContext(
  browser: Browser,
  theme: Theme | null,
  options: Parameters<Browser['newContext']>[0] = {},
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: WEB_ORIGIN, ...options });
  if (theme !== null) {
    await context.addCookies([{ name: THEME_COOKIE, value: theme, url: WEB_ORIGIN }]);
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

async function ask(page: Page, done = 'Ready for you to review'): Promise<void> {
  await showPane(page, 'Activity');
  await page.getByLabel('Question for the agent').fill('Why is this case open?');
  await button(page, 'Investigate').click();
  await expect(runStatus(page)).toHaveText(done, { timeout: 30_000 });
  await showPane(page, 'Case');
}

async function caseIdOf(page: Page, externalRef: string): Promise<string> {
  const response = await page.request.get('/api/v1/cases?limit=100&status=closed');
  const { items } = (await response.json()) as { items: { id: string; externalRef: string }[] };
  const found = items.find((item) => item.externalRef === externalRef)?.id;
  if (found === undefined) throw new Error(`${externalRef} is not listed`);
  return found;
}

/** Runs in contexts that reduce motion: axe reads computed colours, never a transition halfway. */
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

test('the first frame has the cookie theme against the system, and the system theme without one', async ({
  browser,
}) => {
  for (const [cookie, system, expected] of [
    ['dark', 'light', 'dark'],
    ['light', 'dark', 'light'],
    [null, 'dark', 'dark'],
    [null, 'light', 'light'],
  ] as const) {
    // No script runs: what shows is the server's HTML and the stylesheet alone.
    const context = await themedContext(browser, cookie, {
      javaScriptEnabled: false,
      colorScheme: system,
    });
    const page = await context.newPage();
    await page.goto('/sign-in');
    const label = `cookie ${String(cookie)}, system ${system}`;
    expect(await sheet(page), label).toBe(SHEET[expected]);
    expect(
      await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
      label,
    ).toBe(expected);
    if (cookie === null) await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    else await expect(page.locator('html')).toHaveAttribute('data-theme', cookie);
    await context.close();
  }
});

test('a theme cookie that is not light or dark is never written into the page', async ({
  request,
}) => {
  for (const value of ['system', 'Dark', 'bluetheme7', '"x7onfocus=alert(1)', 'dark%3B%20x7=1']) {
    const response = await request.get(`${WEB_ORIGIN}/sign-in`, {
      headers: { cookie: `${THEME_COOKIE}=${value}` },
    });
    expect(response.status()).toBe(200);
    const html = await response.text();
    const root = /<html\b[^>]*>/.exec(html)?.[0] ?? '';
    expect(root, value).not.toContain('data-theme');
    expect(html, value).not.toContain(value);
  }
});

test('the theme choice changes the page at once, writes the cookie, survives sign-out, and System follows the system live', async ({
  browser,
}) => {
  const context = await themedContext(browser, null, { colorScheme: 'light' });
  const page = await context.newPage();
  await signIn(page, USERS.manager.email);
  expect(await themeChecked(page, 'System')).toBe(true);
  await page.evaluate(() => {
    (window as unknown as { __sameDocument?: boolean }).__sameDocument = true;
  });

  await chooseTheme(page, 'Dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await sheet(page)).toBe(SHEET.dark);
  expect(
    await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument),
  ).toBe(true);
  const written = (await context.cookies()).find((cookie) => cookie.name === THEME_COOKIE);
  expect(written).toMatchObject({ value: 'dark', path: '/', sameSite: 'Lax', secure: false });
  expect(written?.expires ?? 0).toBeGreaterThan(Date.now() / 1000 + ONE_YEAR_SECONDS - 120);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await themeChecked(page, 'Dark')).toBe(true);

  await signOut(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect((await context.cookies()).find((cookie) => cookie.name === THEME_COOKIE)?.value).toBe(
    'dark',
  );
  expect(await sheet(page)).toBe(SHEET.dark);

  await signIn(page, USERS.manager.email);
  await chooseTheme(page, 'System');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  expect((await context.cookies()).some((cookie) => cookie.name === THEME_COOKIE)).toBe(false);
  expect(await sheet(page)).toBe(SHEET.light);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => sheet(page)).toBe(SHEET.dark);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => sheet(page)).toBe(SHEET.light);
  await context.close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`every page, dialog and notice passes axe in the ${theme} theme`, async ({ browser }) => {
    test.setTimeout(240_000);
    const other = theme === 'light' ? 'dark' : 'light';
    const open = async (email: string) => {
      const context = await themedContext(browser, theme, {
        colorScheme: other,
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      await page.goto('/sign-in');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page, 'sign-in');
      await signIn(page, email);
      return { context, page };
    };

    const requester = await open(USERS.tier1.email);
    await openCase(requester.page, JOURNEY_CASES.aboveLimit);
    await ask(requester.page);
    await approveCard(requester.page, 'Refund the full order');
    await expect(requester.page.getByRole('status', { name: 'Action result' })).toHaveText(
      'Information: Waiting for approval: Refund 57.00 USD on order ORD-91C0D4. Nothing has run yet.',
    );
    await expectNoSeriousViolations(requester.page, 'case with a proposal and a notice');
    await requester.context.close();

    const { context, page } = await open(USERS.manager.email);
    await page.goto('/');
    await expectNoSeriousViolations(page, 'home');
    await page.goto('/cases');
    await expectNoSeriousViolations(page, 'cases');
    await openCase(page, JOURNEY_CASES.lateDelivery);
    await ask(page);
    await approveCard(page, 'Refund the shipping fee');
    await expect(page.getByRole('status', { name: 'Action result' })).toHaveText(
      'Success: Done: Refund 6.00 USD on order ORD-8F3A21.',
    );
    await expectNoSeriousViolations(page, 'case after an action ran');
    await openCase(page, JOURNEY_CASES.missingFacts);
    await ask(page);
    await expect(page.getByRole('form', { name: 'Missing facts' })).toBeVisible();
    await expectNoSeriousViolations(page, 'case with a form');

    await page.goto('/approvals');
    await expect(page.getByRole('heading', { level: 1, name: 'Approvals' })).toBeVisible();
    await expectNoSeriousViolations(page, 'approvals');
    for (const [verb, title] of [
      ['Approve refund', 'Refund 57.00 USD on order ORD-91C0D4?'],
      ['Reject…', 'Reject this refund?'],
    ] as const) {
      await page.getByRole('button', { name: new RegExp(`^${verb}: `) }).click();
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      await expectNoSeriousViolations(page, `${verb} dialog`);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }

    const closed = await caseIdOf(page, JOURNEY_CASES.closed);
    await page.goto(`/cases/${closed}/log`);
    await page
      .getByRole('list', { name: 'Steps' })
      .getByRole('button', { name: /^Published the case view/ })
      .first()
      .click();
    await expect(page.getByRole('group', { name: 'Case view at this step' })).toBeVisible();
    await expectNoSeriousViolations(page, 'replay');

    for (const path of ['/audit', '/policies', '/usage', '/no-such-page']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectNoSeriousViolations(page, path);
    }
    await context.close();

    const admin = await open(USERS.admin.email);
    await admin.page.goto('/settings');
    await expect(admin.page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSeriousViolations(admin.page, 'settings');
    await admin.context.close();
  });

  test(`the kill-switch view passes axe in the ${theme} theme`, async ({ browser, request }) => {
    test.setTimeout(120_000);
    await harness(request, 'restart', { scenarios: JOURNEY_SCENARIOS, killSwitch: 'on' });
    try {
      const context = await themedContext(browser, theme, { reducedMotion: 'reduce' });
      const page = await context.newPage();
      await signIn(page, USERS.manager.email);
      await openCase(page, JOURNEY_CASES.accountAccess);
      await ask(page, 'Finished without the AI model');
      await expectNoSeriousViolations(page, 'kill-switch view');
      await context.close();
    } finally {
      await harness(request, 'restart', { scenarios: JOURNEY_SCENARIOS });
    }
  });
}

test('fonts come from the app with a long cache time, and nothing leaves the origin', async ({
  browser,
}) => {
  const context = await themedContext(browser, null);
  const page = await context.newPage();
  const requested: string[] = [];
  const fonts: { url: string; status: number; cache: string; type: string }[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('data:')) requested.push(request.url());
  });
  page.on('response', (response) => {
    if (response.request().resourceType() === 'font') {
      const headers = response.headers();
      fonts.push({
        url: response.url(),
        status: response.status(),
        cache: headers['cache-control'] ?? '',
        type: headers['content-type'] ?? '',
      });
    }
  });

  await signIn(page, USERS.manager.email);
  await openCase(page, JOURNEY_CASES.lateDelivery);
  await ask(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  expect(requested.filter((url) => new URL(url).origin !== WEB_ORIGIN)).toEqual([]);
  expect(fonts.length).toBeGreaterThan(0);
  for (const font of fonts) {
    expect(new URL(font.url).origin).toBe(WEB_ORIGIN);
    expect(font.url).toMatch(/\/_next\/static\/media\/[^/]+\.woff2$/);
    expect(font).toMatchObject({ status: 200, type: 'font/woff2' });
    expect(font.cache).toContain(`max-age=${String(ONE_YEAR_SECONDS)}`);
    expect(font.cache).toContain('immutable');
  }
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.weight),
  );
  expect(loaded.length).toBeGreaterThan(0);
  await context.close();
});

test('mono text uses only the weights shipped, no text asks for italic, and nothing is faked', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await themedContext(browser, null);
  const page = await context.newPage();
  await page.goto('/sign-in');
  expect(await fontFaults(page), 'sign-in').toEqual([]);
  await signIn(page, USERS.manager.email);
  await openCase(page, JOURNEY_CASES.lateDelivery);
  await ask(page);
  await expect(page.getByRole('group', { name: /^Policy LD-1/ })).toBeVisible();
  expect(await fontFaults(page), 'case with a proposal and a policy clause').toEqual([]);
  const closed = await caseIdOf(page, JOURNEY_CASES.closed);
  for (const path of ['/', '/cases', '/approvals', '/audit', '/policies', '/usage']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await fontFaults(page), path).toEqual([]);
  }
  await page.goto(`/cases/${closed}/log`);
  await page
    .getByRole('list', { name: 'Steps' })
    .getByRole('button', { name: /^Published the case view/ })
    .first()
    .click();
  await expect(page.getByRole('group', { name: 'Case view at this step' })).toBeVisible();
  expect(await fontFaults(page), 'replay').toEqual([]);
  await context.close();
});

test('every other case view the agent proposes draws mono only at the weights shipped', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await themedContext(browser, null);
  const page = await context.newPage();
  await signIn(page, USERS.manager.email);
  await openCase(page, JOURNEY_CASES.aboveLimit);
  await ask(page);
  await expect(page.getByRole('region', { name: 'Refund the full order' })).toBeVisible();
  expect(await fontFaults(page), 'case with a refund above the limit').toEqual([]);
  await openCase(page, JOURNEY_CASES.accountAccess);
  await ask(page);
  await expect(page.getByRole('region', { name: 'Escalate to tier 2' })).toBeVisible();
  expect(await fontFaults(page), 'case with an escalation').toEqual([]);
  await openCase(page, JOURNEY_CASES.missingFacts);
  await ask(page);
  const form = page.getByRole('form', { name: 'Missing facts' });
  await expect(form).toBeVisible();
  expect(await fontFaults(page), 'case with a form').toEqual([]);
  await form.getByLabel('Order number').fill('ORD-0A1B2C');
  await form.getByLabel('Purchase date').fill('2026-10-02');
  await button(form, 'Send to the agent').click();
  await expect(page.getByRole('status', { name: 'Action result' })).toHaveText(
    'Information: Sent to the agent. It is working on it.',
  );
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Provided by the reviewer' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Internal note' })).toBeVisible();
  expect(await fontFaults(page), 'case after the form').toEqual([]);
  await context.close();
});

for (const width of [1280, 390]) {
  test(`on a case page, a key-value list ${width > 640 ? 'aligns each label and value on the first baseline' : 'keeps each label and value on one line, in full,'} at ${String(width)} px`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await themedContext(browser, null, { viewport: { width, height: 900 } });
    const page = await context.newPage();
    await signIn(page, USERS.manager.email);
    await openCase(page, JOURNEY_CASES.lateDelivery);
    await ask(page);
    const list = page.getByRole('region', { name: 'Case facts' });
    await expect(list.getByText('Shipping fee')).toBeVisible();
    const rows = await list.evaluate((section) => {
      const firstBaseline = (element: Element): number => {
        const probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0';
        element.prepend(probe);
        const baseline = probe.getBoundingClientRect().bottom;
        probe.remove();
        return baseline;
      };
      return [...section.querySelectorAll('dt')].map((term) => {
        const value = term.nextElementSibling;
        if (value?.tagName !== 'DD') throw new Error(`No value after ${term.textContent}`);
        const [termBox, valueBox] = [term, value].map((element) => element.getBoundingClientRect());
        return {
          label: term.textContent,
          termBaseline: firstBaseline(term),
          valueBaseline: firstBaseline(value),
          termRight: termBox?.right ?? 0,
          valueLeft: valueBox?.left ?? 0,
          valueCut: value.scrollWidth > value.clientWidth,
        };
      });
    });
    expect(rows.map((row) => row.label)).toEqual([
      'Customer',
      'Promised',
      'Delivered',
      'Carrier',
      'Shipping fee',
    ]);
    for (const row of rows) {
      expect(row.valueLeft, row.label).toBeGreaterThan(row.termRight);
      expect(Math.abs(row.valueBaseline - row.termBaseline), row.label).toBeLessThan(0.5);
      expect(row.valueCut, row.label).toBe(false);
    }
    await context.close();
  });
}

test('with the font files blocked, every page is readable and a case can be read and an action approved', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await themedContext(browser, null);
  let blocked = 0;
  await context.route('**/*.woff2', async (route) => {
    blocked += 1;
    await route.abort();
  });
  const page = await context.newPage();
  await signIn(page, USERS.tier1.email);
  for (const path of ['/approvals', '/audit', '/policies', '/usage', '/cases']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await pageScrollsSideways(page), path).toBe(false);
  }
  await openCase(page, JOURNEY_CASES.lateDelivery);
  await ask(page);
  const refund = page.getByRole('region', { name: 'Refund the shipping fee' });
  await expect(refund).toContainText('Refund 6.00 USD on order ORD-8F3A21');
  await expect(page.getByText('Proposed by the agent').first()).toBeVisible();
  await approveCard(page, 'Refund the shipping fee');
  await expect(page.getByRole('status', { name: 'Action result' })).toHaveText(
    'Success: Done: Refund 6.00 USD on order ORD-8F3A21.',
  );
  expect(blocked).toBeGreaterThan(0);
  await context.close();
});

test('layout shift on the queue and on a case page stays small, with and without the fonts', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const shifts: Record<string, number> = {};
  for (const fontsBlocked of [false, true]) {
    const context = await themedContext(browser, null);
    if (fontsBlocked) await context.route('**/*.woff2', (route) => route.abort());
    await context.addInitScript(() => {
      const record = window as unknown as { __shift: number };
      record.__shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[]) {
          if (!entry.hadRecentInput) record.__shift += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    const page = await context.newPage();
    await signIn(page, USERS.tier2.email);
    const measure = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.waitForTimeout(1000);
      const value = await page.evaluate(() => (window as unknown as { __shift: number }).__shift);
      shifts[`${name}, fonts ${fontsBlocked ? 'blocked' : 'served'}`] = value;
      expect(value, name).toBeLessThan(0.1);
    };
    await page.goto('/cases');
    await expect(
      page.getByRole('link', { name: new RegExp(`^${JOURNEY_CASES.lateDelivery}:`) }),
    ).toBeVisible();
    await measure('/cases');
    await page.goto(await openCase(page, JOURNEY_CASES.lateDelivery));
    await expect(page.getByTestId('investigation')).toBeVisible();
    await measure('case page');
    await context.close();
  }
  await testInfo.attach('layout-shift.json', {
    body: JSON.stringify(shifts, null, 2),
    contentType: 'application/json',
  });
});

const REFLOW_WIDTHS: readonly { width: number; sidebar: 'expanded' | null }[] = [
  { width: 1440, sidebar: null },
  { width: 1024, sidebar: null },
  { width: 1024, sidebar: 'expanded' },
  { width: 720, sidebar: null },
  { width: 390, sidebar: null },
  { width: 320, sidebar: null },
];

for (const { width, sidebar } of REFLOW_WIDTHS) {
  const named = sidebar === null ? '' : ` with the sidebar ${sidebar}`;
  test(`no page scrolls sideways at ${String(width)} px${named}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await themedContext(browser, null, { viewport: { width, height: 800 } });
    const keepSidebar = async (): Promise<void> => {
      if (sidebar !== null) {
        await context.addCookies([{ name: 'cl-sidebar', value: sidebar, url: WEB_ORIGIN }]);
      }
    };
    await keepSidebar();
    const page = await context.newPage();
    await page.goto('/sign-in');
    expect(await pageScrollsSideways(page), 'sign-in').toBe(false);
    await signIn(page, USERS.manager.email);
    await openCase(page, JOURNEY_CASES.lateDelivery);
    await ask(page);
    expect(await pageScrollsSideways(page), 'case with a proposal').toBe(false);
    if (sidebar === 'expanded') {
      const box = await page.locator('[data-shell] > [data-nav-surface]').boundingBox();
      expect(box?.width).toBe(216);
    }
    const closed = await caseIdOf(page, JOURNEY_CASES.closed);
    for (const path of [
      '/',
      '/cases',
      '/approvals',
      '/audit',
      '/policies',
      '/usage',
      `/cases/${closed}/log`,
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await pageScrollsSideways(page), path).toBe(false);
    }
    // Leave the signed-in pages first: a request still loading would end the session and race.
    await page.goto('about:blank');
    await context.clearCookies();
    await keepSidebar();
    await signIn(page, USERS.admin.email);
    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await pageScrollsSideways(page), '/settings').toBe(false);
    await context.close();
  });
}

test('with forced colours, focus, borders and the selected state stay visible', async ({
  browser,
}) => {
  const context = await themedContext(browser, null);
  const page = await context.newPage();
  await page.emulateMedia({ forcedColors: 'active' });
  await signIn(page, USERS.tier2.email);

  const toggle = page.getByRole('switch', { name: 'Assigned to me' });
  const track = toggle.locator('span').first();
  const thumbAt = async () => (await track.locator('span').boundingBox())?.x ?? 0;
  await expect(toggle).toContainText('Off');
  const offAt = await thumbAt();
  await toggle.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  const focus = await toggle.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(focus.style).not.toBe('none');
  expect(focus.width).toBeGreaterThan(0);
  expect(await track.evaluate((element) => getComputedStyle(element).borderTopStyle)).not.toBe(
    'none',
  );

  await page.keyboard.press('Enter');
  await expect(toggle).toBeChecked();
  await expect(toggle).toContainText('On');
  await expect(page.getByRole('table', { name: 'Cases assigned to you' })).toBeVisible();
  await expect(toggle).toBeFocused();
  expect(await thumbAt()).toBeGreaterThan(offAt);

  expect(await themeChecked(page, 'System')).toBe(true);
  const current = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Cases' });
  await expect(current).toHaveAttribute('aria-current', 'page');
  await expect(current).toHaveCSS('border-left-style', 'solid');
  await expect(current).toHaveCSS('border-left-width', '3px');
  await expect(current).toHaveCSS('font-weight', '700');
  await current.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(current).toBeFocused();
  expect(await current.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe(
    'none',
  );
  await context.close();
});
