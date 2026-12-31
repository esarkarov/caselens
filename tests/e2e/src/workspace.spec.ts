import AxeBuilder from '@axe-core/playwright';
import type { APIRequestContext, Browser, BrowserContext, Locator, Page } from '@playwright/test';

import { approveCard } from './approve-card';
import type { StreamRecord } from './harness/server';
import { expect, test } from './policy-watch';
import {
  HARNESS_URL,
  JOURNEY_CASES,
  JOURNEY_SCENARIOS,
  SEED_PASSWORD,
  USERS,
  WEB_ORIGIN,
} from './runs-setup';
import { panes, showPane, type PaneName } from './workspace-panes';

/**
 * UI milestone M12a on the production build (`next start`): the case, record and activity panes by
 * the workspace's own width, nothing lost when they move, and what stays in view in each of them.
 */

type Layout = 'one' | 'two' | 'three';
type Sidebar = 'expanded' | 'rail';

const PANES: readonly PaneName[] = ['Case', 'Record', 'Activity'];
const HEADINGS: Readonly<Record<PaneName, string>> = {
  Case: 'Case view',
  Record: 'Record',
  Activity: 'Activity',
};
const TABS: Readonly<Record<Layout, readonly PaneName[]>> = {
  one: PANES,
  two: ['Record', 'Activity'],
  three: [],
};
const PAUSED = 'Updates paused. What you see may be out of date.';

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name });
const runStatus = (page: Page) => page.getByRole('status', { name: 'Run status' });
const result = (page: Page) => page.getByRole('status', { name: 'Action result' });
const question = (page: Page) => page.getByLabel('Question for the agent');
/** The section of a pane, whatever role it has at the moment. */
const pane = (page: Page, name: PaneName) =>
  panes(page).locator('section', {
    has: page.locator('h2', { hasText: new RegExp(`^${HEADINGS[name]}$`) }),
  });

async function harness(request: APIRequestContext, action: string, params: Record<string, string>) {
  const response = await request.get(`${HARNESS_URL}/${action}`, { params, timeout: 120_000 });
  expect(response.ok(), `harness ${action}`).toBe(true);
}

test.beforeEach(async ({ request }) => {
  await harness(request, 'reset', { scenarios: JOURNEY_SCENARIOS, history: 'false' });
});

async function newContext(
  browser: Browser,
  options: Parameters<Browser['newContext']>[0] & {
    sidebar?: Sidebar | null;
    theme?: 'light' | 'dark';
  } = {},
): Promise<BrowserContext> {
  const { sidebar = null, theme, ...rest } = options;
  const context = await browser.newContext({
    baseURL: WEB_ORIGIN,
    reducedMotion: 'reduce',
    ...rest,
  });
  const cookies = [
    ...(sidebar === null ? [] : [{ name: 'cl-sidebar', value: sidebar, url: WEB_ORIGIN }]),
    ...(theme === undefined ? [] : [{ name: 'cl-theme', value: theme, url: WEB_ORIGIN }]),
  ];
  if (cookies.length > 0) await context.addCookies(cookies);
  return context;
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
}

async function openCase(page: Page, email: string, externalRef: string): Promise<string> {
  await signIn(page, email);
  const session = page.waitForResponse((response) =>
    /\/api\/v1\/cases\/[^/]+\/session$/.test(response.url()),
  );
  await page.getByRole('link', { name: new RegExp(`^${externalRef}:`) }).click();
  const { session: opened } = (await (await session).json()) as { session: { id: string } };
  await expect(page.getByTestId('investigation')).toBeVisible();
  return opened.id;
}

async function ask(page: Page, done = 'Ready for you to review'): Promise<void> {
  await showPane(page, 'Activity');
  await question(page).fill('Why is this case open?');
  await button(page, 'Investigate').click();
  await expect(runStatus(page)).toHaveText(done, { timeout: 30_000 });
}

async function streamsOf(request: APIRequestContext, sessionId: string): Promise<StreamRecord[]> {
  const response = await request.get(`${HARNESS_URL}/streams`, { params: { session: sessionId } });
  return (await response.json()) as StreamRecord[];
}

const pageScrollsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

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

/** Where each visible pane stands, and how wide it is. */
async function columns(page: Page): Promise<Partial<Record<PaneName, [x: number, width: number]>>> {
  const found: Partial<Record<PaneName, [number, number]>> = {};
  for (const name of PANES) {
    const box = await pane(page, name).boundingBox();
    if (box !== null) found[name] = [Math.round(box.x), Math.round(box.width)];
  }
  return found;
}

const LAYOUTS: readonly [width: number, sidebar: Sidebar | null, layout: Layout][] = [
  [1440, 'expanded', 'three'],
  [1440, 'rail', 'three'],
  [1280, null, 'three'],
  [1280, 'expanded', 'two'],
  [1024, null, 'two'],
  [1024, 'expanded', 'two'],
  [820, null, 'two'],
  [390, null, 'one'],
  [320, null, 'one'],
];

test('the panes follow the width of the workspace in the first painted frame and after loading', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const signedIn = await newContext(browser);
  const first = await signedIn.newPage();
  await openCase(first, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  const url = first.url();
  const storageState = await signedIn.storageState();
  await signedIn.close();

  for (const [width, sidebar, layout] of LAYOUTS) {
    const label = `${String(width)} px, sidebar ${String(sidebar)}`;
    const viewport = { width, height: 800 };

    // No script runs: what shows is the server's HTML and the stylesheet alone.
    const still = await newContext(browser, {
      sidebar,
      storageState,
      viewport,
      javaScriptEnabled: false,
    });
    const painted = await still.newPage();
    await painted.goto(url);
    const atFirst = await columns(painted);
    await expect(painted.getByRole('tab'), `${label}, no roles without script`).toHaveCount(0);
    await still.close();

    const live = await newContext(browser, { sidebar, storageState, viewport });
    const page = await live.newPage();
    await page.goto(url);
    await expect(runStatus(page)).toHaveText('No investigation yet');
    await expect(panes(page), label).toHaveAttribute('data-layout', layout);
    const loaded = await columns(page);
    expect(loaded, `${label}, loaded as first painted`).toEqual(atFirst);
    await expect(page.getByRole('tab'), label).toHaveText([...TABS[layout]]);
    await expect(page.getByRole('tablist'), label).toHaveCount(layout === 'three' ? 0 : 1);

    const [caseX = 0, caseWidth = 0] = loaded.Case ?? [];
    const right = caseX + caseWidth;
    if (layout === 'one') {
      expect(loaded, label).toEqual({ Case: [0, width] });
    } else {
      expect(loaded.Record, label).toEqual([right + 1, 299]);
      expect(right + 300, `${label}, the workspace is full`).toBe(width);
    }
    if (layout === 'two') expect(loaded.Activity, label).toBeUndefined();
    if (layout === 'three') expect(loaded.Activity, label).toEqual([caseX - 240, 239]);
    await live.close();
  }
});

test('nothing typed is lost when the panes move, and the stream is opened once', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const context = await newContext(browser, { viewport: { width: 1440, height: 800 } });
  const page = await context.newPage();
  const sessionId = await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);

  const reply = page.getByRole('region', { name: 'Reply to the customer', includeHidden: true });
  const draft = reply.getByLabel('Draft text');
  await draft.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' An edited end.');
  await question(page).fill('A question not sent');
  await page.getByText('Technical details').click();
  const draftElement = await draft.elementHandle();
  const questionElement = await question(page).elementHandle();

  const kept = async (where: string) => {
    await expect(draft, where).toHaveCount(1);
    await expect(question(page), where).toHaveCount(1);
    await expect(draft, where).toHaveValue(/ An edited end\.$/);
    await expect(question(page), where).toHaveValue('A question not sent');
    expect(await draft.evaluate((now, then) => now === then, draftElement), where).toBe(true);
    expect(await question(page).evaluate((now, then) => now === then, questionElement), where).toBe(
      true,
    );
    await expect(page.locator('details[open]'), where).toHaveCount(1);
  };

  for (const [width, layout] of [
    [1440, 'three'],
    [1000, 'two'],
    [390, 'one'],
    [1000, 'two'],
    [1440, 'three'],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await expect(panes(page)).toHaveAttribute('data-layout', layout);
    for (const name of TABS[layout]) {
      await page.getByRole('tab', { name }).click();
      await expect(pane(page, name)).toBeVisible();
      await kept(`${String(width)} px, ${name}`);
    }
    if (layout === 'three') {
      const collapse = button(page, 'Collapse sidebar');
      if (await collapse.isVisible()) await collapse.click();
      else await button(page, 'Expand sidebar').click();
    }
    await kept(`${String(width)} px`);
  }

  expect(await streamsOf(request, sessionId)).toHaveLength(1);
  await context.close();
});

test('an approved refund is answered in view on a phone, once, without changing the tab', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await newContext(browser, { viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  await showPane(page, 'Case');
  const investigation = page.getByTestId('investigation');
  const connections = await investigation.evaluateHandle((element) => {
    const seen: (string | undefined)[] = [];
    new MutationObserver(() => seen.push(element.dataset.connection)).observe(element, {
      attributeFilter: ['data-connection'],
    });
    return seen;
  });

  await approveCard(page, 'Refund the shipping fee');

  const answer = 'Success: Done: Refund 6.00 USD on order ORD-8F3A21.';
  await expect(result(page)).toHaveText(answer);
  await expect(result(page)).toBeInViewport({ ratio: 1 });
  await expect(result(page)).toBeFocused();
  await expect(page.getByText(answer)).toHaveCount(1);
  await expect(page.getByRole('tab', { name: 'Case' })).toHaveAttribute('aria-selected', 'true');
  const box = await result(page).boundingBox();
  const bar = await page.locator('[data-top-bar]').boundingBox();
  expect(box?.y ?? 0).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0));

  await showPane(page, 'Record');
  await expect(
    pane(page, 'Record').getByRole('list', { name: 'Requests' }).getByRole('listitem'),
  ).toContainText('Status: Done');
  await expect(page.getByText(answer)).toHaveCount(1);

  await expect.poll(() => connections.jsonValue(), { timeout: 15_000 }).toContain('live');
  await expect(investigation).toHaveAttribute('data-connection', 'closed', { timeout: 15_000 });
  expect(await connections.jsonValue(), 'a normal end is no trouble').not.toContain('reconnecting');
  await context.close();
});

test('the tabs work by keyboard, and only where tabs are shown', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await newContext(browser, { viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);

  for (const [width, layout, names] of [
    [390, 'one', PANES],
    [1000, 'two', TABS.two],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    // CSS hides a tab before React has measured the new width and moves among the new tabs.
    await expect(panes(page)).toHaveAttribute('data-layout', layout);
    await expect(page.getByRole('tab')).toHaveText([...names]);
    const chosen = page.getByRole('tab', { selected: true });
    await expect(chosen).toHaveCount(1);
    await chosen.focus();
    await page.keyboard.press('Home');
    await expect(chosen).toHaveText(names[0] ?? '');
    for (const name of [...names.slice(1), names[0]]) {
      await page.keyboard.press('ArrowRight');
      await expect(chosen).toHaveText(name ?? '');
      await expect(chosen).toBeFocused();
      await expect(page.getByRole('tabpanel')).toHaveAccessibleName(HEADINGS[name ?? 'Case']);
    }
    await page.keyboard.press('ArrowLeft');
    await expect(chosen).toHaveText('Activity');
    await page.keyboard.press('Tab');
    await expect(pane(page, 'Activity')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(question(page)).toBeFocused();
  }

  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(panes(page)).toHaveAttribute('data-layout', 'three');
  await expect(page.locator('[role=tab], [role=tablist], [role=tabpanel]')).toHaveCount(0);
  for (const name of PANES) {
    await expect(page.getByRole('region', { name: HEADINGS[name], exact: true })).toBeVisible();
  }
  await context.close();
});

test('on a phone a run is followed in Activity from the question to the view', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await newContext(browser, { viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await expect(pane(page, 'Case')).toContainText('No case view yet.');
  await showPane(page, 'Activity');
  const activity = page.getByRole('tab', { name: 'Activity' });

  await question(page).fill('Why is this case open?');
  await button(page, 'Investigate').click();
  await expect(runStatus(page)).toHaveText(/Starting|Running/);
  await expect(page.getByRole('list', { name: 'Phase list' })).toContainText('(now)');
  await expect(button(page, 'Investigate')).toHaveAccessibleDescription('A run is in progress.');
  await expect(activity).toHaveAttribute('aria-selected', 'true');

  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
  await expect(activity).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('list', { name: 'Phase list' })).not.toContainText('(now)');

  await showPane(page, 'Case');
  await expect(page.getByText('Shipment scans')).toBeVisible();
  await showPane(page, 'Record');
  await expect(
    page.getByRole('list', { name: 'What the agent read' }).getByRole('listitem'),
  ).not.toHaveCount(0);
  await context.close();
});

test('with the model switched off, neither the case page nor the log names the agent as an author', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  await harness(request, 'restart', { scenarios: JOURNEY_SCENARIOS, killSwitch: 'on' });
  try {
    const context = await newContext(browser, { viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
    await ask(page, 'Finished without the AI model');

    const onTheCasePage = async (when: string) => {
      const latest = page.getByRole('region', { name: 'Latest run' });
      await expect(latest.getByText('CaseLens', { exact: true }), when).toHaveCount(1);
      await expect(latest.getByText(/^The AI model is switched off/), when).toHaveCount(1);
      await expect(pane(page, 'Record'), when).toContainText('Nothing. The model was not called.');
      expect(await page.locator('body').innerText(), when).not.toMatch(/\bAgent\b/);
    };
    await onTheCasePage('live');
    await page.reload();
    await expect(runStatus(page)).toHaveText('Finished without the AI model');
    await onTheCasePage('after a reload');

    await page.getByRole('link', { name: 'Log and replay' }).click();
    const steps = page.getByRole('list', { name: 'Steps' });
    await expect(steps.getByText('Written by CaseLens:')).toBeVisible();
    await expect(steps.getByRole('listitem').filter({ hasText: 'Wrote a note' })).toContainText(
      'CaseLens',
    );
    expect(await page.locator('body').innerText()).not.toMatch(/\bAgent\b|by the agent/);
    await context.close();
  } finally {
    await harness(request, 'restart', { scenarios: JOURNEY_SCENARIOS });
  }
});

test('interrupted updates are said in the header whatever pane is open, and taken back', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  await harness(request, 'reset', {
    scenarios: `${JOURNEY_CASES.lateDelivery}=stall`,
    history: 'false',
  });
  const context = await newContext(browser, { viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  const session = await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await ask(page, 'Running');
  await expect(page.getByTestId('investigation')).toHaveAttribute('data-connection', 'live');
  await expect(page.getByText(PAUSED)).toHaveCount(0);

  await harness(request, 'hold', { session });
  await harness(request, 'drop', { session });
  await expect(page.getByText(PAUSED)).toHaveCount(1);
  for (const name of PANES) {
    await showPane(page, name);
    await expect(page.getByText(PAUSED)).toBeVisible();
  }
  await expect(page.getByText(PAUSED)).toHaveCount(1);

  await harness(request, 'release', { session });
  await expect(page.getByText(PAUSED)).toHaveCount(0, { timeout: 30_000 });
  await button(page, 'Cancel run').click();
  await expect(runStatus(page)).toHaveText('Cancelled');
  await context.close();
});

test('a role that may not read policies sees no limits and no error', async ({ browser }) => {
  const context = await newContext(browser, { viewport: { width: 1440, height: 800 } });
  const page = await context.newPage();
  const limits = page.getByRole('heading', { name: 'Refund limits, policy v1' });
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await expect(limits).toBeVisible();
  await expect(pane(page, 'Record')).toContainText('50.00');
  await expect(pane(page, 'Record')).toContainText('In the currency of the order.');

  await page.route('**/api/v1/policies', (route) =>
    route.fulfill({
      status: 403,
      json: { error: { code: 'forbidden', message: 'x', requestId: crypto.randomUUID() } },
    }),
  );
  const refused = page.waitForResponse((response) => response.url().endsWith('/api/v1/policies'));
  await page.reload();
  expect((await refused).status()).toBe(403);
  await expect(pane(page, 'Record')).toContainText('What the agent read');
  await expect(limits).toHaveCount(0);
  await expect(pane(page, 'Record')).not.toContainText(/limit|could not/i);
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  await context.close();
});

test('once the server has compared the currency, the limits name it', async ({ browser }) => {
  const context = await newContext(browser, { viewport: { width: 1440, height: 800 } });
  const page = await context.newPage();
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);

  await expect(pane(page, 'Record')).toContainText('50.00 USD');
  await expect(pane(page, 'Record')).not.toContainText('In the currency of the order.');
  await expect(
    pane(page, 'Record').getByRole('list', { name: 'Proposed actions' }).getByRole('listitem'),
  ).toContainText(['Can be sent', 'Can be sent']);
  await context.close();
});

test('the side panes stay in view while the case scrolls, and scroll by keyboard', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await newContext(browser, { viewport: { width: 1440, height: 500 } });
  const page = await context.newPage();
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await ask(page);

  for (const [width, names] of [
    [1440, ['Record', 'Activity']],
    [1000, ['Record']],
  ] as const) {
    await page.setViewportSize({ width, height: 500 });
    await page.evaluate(() => {
      window.scrollTo(0, 700);
    });
    for (const name of names) {
      const section = pane(page, name);
      const box = await section.boundingBox();
      expect(box?.y ?? -1, name).toBeGreaterThanOrEqual(0);
      expect((box?.y ?? 0) + (box?.height ?? 0), name).toBeLessThanOrEqual(500.5);
      if (name === 'Record') {
        await section.focus();
        await page.keyboard.press('End');
        await expect
          .poll(() => section.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(0);
      }
    }
  }
  await context.close();
});

test('on a phone the tabs never hide a focused element, and a pane opens at its top', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await newContext(browser, { viewport: { width: 390, height: 500 } });
  const page = await context.newPage();
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  await showPane(page, 'Case');
  const tabs = page.getByRole('tablist');
  const tabsBottom = async () => {
    const box = await tabs.boundingBox();
    return (box?.y ?? 0) + (box?.height ?? 0);
  };

  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  const bar = await page.locator('[data-top-bar]').boundingBox();
  expect(Math.round((await tabs.boundingBox())?.y ?? 0)).toBe(Math.round(bar?.height ?? 0));

  const controls = pane(page, 'Case').locator('button:enabled, textarea, a, summary');
  const count = await controls.count();
  expect(count).toBeGreaterThan(2);
  await controls.last().focus();
  for (let step = 0; step < count; step++) {
    await page.keyboard.press('Shift+Tab');
    const hidden = await page.evaluate(
      (bottom) => {
        const focused = document.activeElement;
        if (focused === null || focused.closest('[data-workspace-tabs]')) return null;
        return focused.closest('section') !== null && focused.getBoundingClientRect().top < bottom
          ? focused.outerHTML.slice(0, 120)
          : null;
      },
      (await tabsBottom()) - 1,
    );
    expect(hidden).toBeNull();
  }

  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await showPane(page, 'Record');
  const heading = await page.getByRole('heading', { name: 'Record', exact: true }).boundingBox();
  expect(heading?.y ?? 0).toBeGreaterThanOrEqual((await tabsBottom()) - 1);
  expect(heading?.y ?? 999).toBeLessThan(250);
  await context.close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`every layout and tab fits its width and passes axe in the ${theme} theme`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const context = await newContext(browser, { theme, viewport: { width: 1440, height: 800 } });
    const page = await context.newPage();
    await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
    await ask(page);

    for (const [width, layout] of [
      [1440, 'three'],
      [1000, 'two'],
      [720, 'one'],
      [390, 'one'],
      [320, 'one'],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect(panes(page)).toHaveAttribute('data-layout', layout);
      for (const name of layout === 'three' ? (['Case'] as const) : TABS[layout]) {
        await showPane(page, name);
        const where = `${String(width)} px, ${name}`;
        expect(await pageScrollsSideways(page), where).toBe(false);
        await expectNoSeriousViolations(page, where);
      }
    }
    await context.close();
  });
}
