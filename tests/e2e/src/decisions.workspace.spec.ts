import AxeBuilder from '@axe-core/playwright';
import type { APIRequestContext, Browser, Locator, Page } from '@playwright/test';

import { approveCard, confirmReply, confirmation } from './approve-card';
import { expect, test } from './policy-watch';
import { QUESTION, questionWeekday, stubTenWeekdays } from './questioned-weekday';
import {
  HARNESS_URL,
  JOURNEY_CASES,
  JOURNEY_SCENARIOS,
  SEED_PASSWORD,
  USERS,
  WEB_ORIGIN,
} from './runs-setup';
import { stubLookups } from './stubbed-lookups';
import { WARNING, addWarning } from './warned-view';
import { panes, showPane } from './workspace-panes';

/**
 * UI milestone M12b on the production build (`next start`): what a person reads before a decision,
 * the confirmation, the closed draft of a phone, the margin and the time scale.
 */

const REFUND = 'Refund 6.00 USD on order ORD-8F3A21';
const REPLY = 'Send this reply to the customer by email';
const PAUSED = 'Updates paused. What you see may be out of date.';

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name });
const card = (page: Page, title: string) => page.getByRole('region', { name: title });
const runStatus = (page: Page) => page.getByRole('status', { name: 'Run status' });
const result = (page: Page) => page.getByRole('status', { name: 'Action result' });
const readingLine = (page: Page) => page.getByTestId('reading-line');
const passageOf = (page: Page, text: string) =>
  page.locator('[id^="passage-"]').filter({ hasText: text });

async function harness(request: APIRequestContext, action: string, params: Record<string, string>) {
  const response = await request.get(`${HARNESS_URL}/${action}`, { params, timeout: 120_000 });
  expect(response.ok(), `harness ${action}`).toBe(true);
}

test.beforeEach(async ({ request }) => {
  await harness(request, 'reset', { scenarios: JOURNEY_SCENARIOS, history: 'true' });
});

async function openPage(
  browser: Browser,
  width: number,
  options: Parameters<Browser['newContext']>[0] & { theme?: 'light' | 'dark' } = {},
): Promise<Page> {
  const { theme, ...rest } = options;
  const context = await browser.newContext({
    baseURL: WEB_ORIGIN,
    reducedMotion: 'reduce',
    viewport: { width, height: 844 },
    ...rest,
  });
  if (theme !== undefined) {
    await context.addCookies([{ name: 'cl-theme', value: theme, url: WEB_ORIGIN }]);
  }
  return context.newPage();
}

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
  return opened.id;
}

async function investigate(page: Page): Promise<void> {
  await showPane(page, 'Activity');
  await page.getByLabel('Question for the agent').fill('Why is this case open?');
  await button(page, 'Investigate').click();
}

async function ask(page: Page): Promise<void> {
  await investigate(page);
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
  await showPane(page, 'Case');
}

/** A finished run whose view has a warning after its two actions. */
async function openWarnedCase(page: Page): Promise<void> {
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  await addWarning(page);
  await page.reload();
  await expect(readingLine(page)).toHaveText(
    `Read first: 1 warning. Then decide: ${REFUND}, ${REPLY}`,
  );
}

const pageScrollsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

async function expectNoSeriousViolations(page: Page, where: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
    );
  expect(serious, where).toEqual([]);
}

/** In view, focused, and not under the bars that stick to the top. */
async function expectReached(page: Page, passage: Locator, where: string): Promise<void> {
  await expect(passage, where).toBeFocused();
  await expect(passage, where).toBeInViewport();
  const covered = await passage.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + 4);
    return top === null || !(element.contains(top) || top.contains(element));
  });
  expect(covered, `${where}, covered`).toBe(false);
}

async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 60; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'reached with the Tab key').toBeFocused();
}

for (const width of [1440, 390]) {
  test(`a warning after the actions is one key press away from every decision at ${String(width)} px`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const page = await openPage(browser, width);
    await openWarnedCase(page);
    const warning = passageOf(page, WARNING);
    const inView = page.getByRole('link', { name: '1 warning in this view.' });

    const line = await readingLine(page).boundingBox();
    expect((line?.y ?? 844) + (line?.height ?? 0), 'in the first screen').toBeLessThanOrEqual(844);

    if (width === 390) await showPane(page, 'Record');
    await tabTo(page, readingLine(page).getByRole('link', { name: '1 warning' }));
    await page.keyboard.press('Enter');
    await expectReached(page, warning, 'from the reading line');

    await readingLine(page).getByRole('link', { name: REFUND }).focus();
    await page.keyboard.press('Enter');
    await expectReached(page, passageOf(page, 'Refund the shipping fee'), 'the decision');

    const refund = card(page, 'Refund the shipping fee');
    const [linkBox, approveBox] = [
      await refund.getByRole('link').boundingBox(),
      await button(refund, 'Approve').boundingBox(),
    ];
    expect((linkBox?.y ?? 0) + (linkBox?.height ?? 0)).toBeLessThanOrEqual(approveBox?.y ?? 0);
    await tabTo(page, refund.getByRole('link'));
    await page.keyboard.press('Enter');
    await expectReached(page, warning, 'from the card');

    await button(refund, 'Approve').focus();
    await page.keyboard.press('Enter');
    const dialog = confirmation(page, REFUND);
    await expect(button(dialog, 'Cancel')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('link')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expectReached(page, warning, 'from the dialog');
    await expect(inView.first()).toHaveCount(1);
    await expect(result(page)).toBeEmpty();
    await page.context().close();
  });
}

test('Cancel sends no request, Approve sends one, and the result names the action', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 390);
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') sent.push(new URL(request.url()).pathname);
  });
  const approve = button(card(page, 'Refund the shipping fee'), 'Approve');
  const dialog = confirmation(page, REFUND);

  await approve.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText(
    'The server checks your limit. Within it, the refund runs at once.',
  );
  await expect(button(dialog, 'Cancel')).toBeFocused();
  // Nothing of the page may lie over the dialog, whatever sticks to its top.
  const covered = await dialog.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return Array.from({ length: 20 }, (_step, at) => top + 2 + ((height - 4) * at) / 19).filter(
      (y) => !element.contains(document.elementFromPoint(left + width / 2, y)),
    );
  });
  expect(covered).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(approve).toBeFocused();
  await expect(approve).toBeEnabled();
  await expect(result(page)).toBeEmpty();
  expect(sent).toEqual([]);

  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(button(dialog, 'Approve')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(result(page)).toHaveText(`Success: Done: ${REFUND}.`);
  await expect(result(page)).toBeFocused();
  expect(sent.filter((path) => path.endsWith('/actions'))).toHaveLength(1);
  expect(sent).toHaveLength(1);
  await expect(readingLine(page)).toHaveText(`Decide: ${REPLY}`);
  await page.context().close();
});

test('on a phone the draft is opened, edited, kept through tabs and widths, and sent', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 390);
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  const reply = card(page, 'Reply to the customer');
  const opener = button(reply, 'Read and edit the draft');
  const draft = reply.getByLabel('Draft text');
  const send = button(reply, 'Send reply…');

  await expect(opener).toBeVisible();
  await expect(draft).toBeHidden();
  await expect(send).toBeHidden();
  await page.setViewportSize({ width: 820, height: 844 });
  await expect(draft).toBeVisible();
  await expect(opener).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });

  await tabTo(page, opener);
  await page.keyboard.press('Enter');
  await expect(draft).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Thank you for waiting.');

  for (const width of [390, 1440, 820, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(panes(page)).toHaveAttribute('data-layout', /./);
    await showPane(page, 'Record');
    await showPane(page, 'Activity');
    if (width === 390) await showPane(page, 'Case');
    await expect(draft, String(width)).toBeVisible();
    await expect(draft, String(width)).toHaveValue(/ Thank you for waiting\.$/);
  }

  await expect(send).toHaveAccessibleDescription(/Request a revision first\.$/);
  await button(reply, 'Request revision').click();
  await expect(result(page)).toHaveText('Information: Sent to the agent. It is working on it.');
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
  await button(reply, 'Read and edit the draft').click();
  await expect(draft).toHaveValue(/ Thank you for waiting\.$/);
  await expect(send).toBeEnabled();
  await send.click();
  await confirmReply(page, 'Thank you for waiting.');
  await expect(result(page)).toHaveText(`Success: Done: ${REPLY}.`);
  await page.context().close();
});

interface Edges {
  readonly labels: readonly { readonly text: string; readonly right: number; readonly y: number }[];
  /** The left edge of the first text of each passage, its label apart. */
  readonly texts: readonly { readonly text: string; readonly left: number; readonly y: number }[];
}

const edgesOf = (page: Page): Promise<Edges> =>
  page.evaluate(() => {
    const boxOf = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects()[0];
    };
    const textIn = (root: Element): Text | undefined => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const holder = node.parentElement;
        if (node.data.trim() === '' || holder?.closest('[data-author-label]')) continue;
        if (holder?.closest('.sr-only')) continue;
        return node;
      }
      return undefined;
    };
    const labels = [...document.querySelectorAll('[data-author-label]')].map((label) => {
      const box = boxOf(label);
      return { text: label.textContent, right: box?.right ?? 0, y: box?.top ?? 0 };
    });
    const texts = [...document.querySelectorAll('[id^="passage-"]')].flatMap((passage) => {
      const node = textIn(passage);
      const box = node && boxOf(node);
      return box ? [{ text: node.data, left: box.left, y: box.top }] : [];
    });
    return { labels, texts };
  });

test('the label stands in a margin where there is room, in the case and in its replay', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 1440);
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  await expect(page.getByText('Rows 1–3 of 3')).toBeVisible();
  await expect(card(page, 'Refund the shipping fee')).toContainText(REFUND);

  const expectMargin = async (where: string) => {
    const { labels, texts } = await edgesOf(page);
    expect(labels.length, where).toBeGreaterThan(4);
    const lefts = texts.filter(({ text }) => text !== 'Late delivery').map(({ left }) => left);
    expect(Math.max(...lefts) - Math.min(...lefts), `${where}, one text edge`).toBeLessThan(1.5);
    const edge = Math.min(...lefts);
    for (const label of labels) {
      expect(label.right, `${where}, ${label.text}`).toBeLessThan(edge - 20);
      const beside = texts.some(({ y }) => Math.abs(y - label.y) < 14);
      if (!label.text.startsWith("Agent's")) expect(beside, `${where}, ${label.text}`).toBe(true);
    }
  };
  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(panes(page)).toHaveAttribute('data-layout', 'three');
    await expectMargin(`${String(width)} px`);
  }
  for (const width of [820, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(panes(page)).toHaveAttribute('data-layout', width === 390 ? 'one' : 'two');
    const { labels, texts } = await edgesOf(page);
    for (const label of labels) {
      expect(
        texts.some(({ y }) => Math.abs(y - label.y) < 10),
        `${String(width)} px, ${label.text} is above`,
      ).toBe(false);
    }
    expect(await pageScrollsSideways(page), String(width)).toBe(false);
  }

  await page.setViewportSize({ width: 1440, height: 844 });
  const closed = await page.request.get('/api/v1/cases?limit=100&status=closed');
  const { items } = (await closed.json()) as { items: { id: string; externalRef: string }[] };
  const caseId = items.find((item) => item.externalRef === JOURNEY_CASES.closed)?.id ?? '';
  await page.goto(`/cases/${caseId}/log`);
  await page
    .getByRole('list', { name: 'Steps' })
    .getByRole('button', { name: /^Published the case view/ })
    .first()
    .click();
  await expect(card(page, 'Refund the full order')).toContainText('Effect, written by the server');
  // A passage that still loads keeps room with a label nobody sees.
  await expect(page.locator('[id^="passage-"] [aria-busy="true"]')).toHaveCount(0);
  await expectMargin('replay');
  await page.context().close();
});

test('a connection that drops between the question and the first event is said', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 1440);
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await expect(page.getByText(PAUSED)).toHaveCount(0);

  const stream = /\/api\/v1\/sessions\/[^/]+\/events/;
  let dropped = 0;
  await page.route(stream, async (route) => {
    dropped += 1;
    await route.abort('connectionreset');
  });
  await investigate(page);
  await expect(page.getByText(PAUSED)).toBeVisible({ timeout: 15_000 });
  expect(dropped).toBeGreaterThan(0);
  await expect(runStatus(page), 'no event has arrived').toHaveText('No investigation yet');

  await page.unroute(stream);
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
  await expect(page.getByText(PAUSED)).toHaveCount(0);
  await page.context().close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`the warning, the confirmation and the open draft fit and pass axe in the ${theme} theme`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const page = await openPage(browser, 1440, { theme });
    await openWarnedCase(page);
    for (const width of [1440, 720, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const where = `${theme}, ${String(width)} px`;
      expect(await pageScrollsSideways(page), where).toBe(false);
      await expectNoSeriousViolations(page, where);
      const opener = button(page, 'Read and edit the draft');
      if (await opener.isVisible()) {
        await opener.click();
        expect(await pageScrollsSideways(page), `${where}, open draft`).toBe(false);
        await expectNoSeriousViolations(page, `${where}, open draft`);
      }
      await button(card(page, 'Refund the shipping fee'), 'Approve').click();
      await expect(confirmation(page, REFUND)).toBeVisible();
      await expectNoSeriousViolations(page, `${where}, confirmation`);
      await page.keyboard.press('Escape');
      await expect(confirmation(page, REFUND)).toHaveCount(0);
    }
    await page.context().close();
  });
}

for (const width of [1440, 390]) {
  test(`an edited reply outlives the approval of a refund and is what gets sent at ${String(width)} px`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const page = await openPage(browser, width);
    await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
    await ask(page);
    const reply = card(page, 'Reply to the customer');
    const draft = reply.getByLabel('Draft text');
    if (width === 390) await button(reply, 'Read and edit the draft').click();
    await draft.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' We are sorry for the wait.');
    const edited = await draft.inputValue();
    const selection = () =>
      draft.evaluate((field: HTMLTextAreaElement) => [field.selectionStart, field.selectionEnd]);
    const cursor = await selection();

    await approveCard(page, 'Refund the shipping fee');
    await expect(result(page)).toHaveText(`Success: Done: ${REFUND}.`);
    await expect(page.getByTestId('workspace-panes')).toContainText(`Done: ${REFUND}`);
    await expect(draft).toBeVisible();
    await expect(draft).toHaveValue(edited);
    expect(await selection()).toEqual(cursor);

    const posted = (path: string) =>
      page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(path));
    const revision = posted('/interactions');
    await button(reply, 'Request revision').click();
    expect((await revision).postData()).toContain(JSON.stringify(edited));
    await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 30_000 });
    if (width === 390) await button(reply, 'Read and edit the draft').click();
    await expect(draft).toHaveValue(edited);
    const action = posted('/actions');
    await button(reply, 'Send reply…').click();
    await confirmReply(page, /\S/);
    expect((await action).postData()).toContain(JSON.stringify(edited));
    await expect(result(page)).toHaveText(`Success: Done: ${REPLY}.`);
    await page.context().close();
  });
}

test('the status goes under a title it has no room beside, and no order number is broken', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 1440);
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  const title = page.getByRole('heading', { level: 1 });
  await expect(card(page, 'Refund the shipping fee')).toContainText(REFUND);

  /** Texts with a short order number, date or policy key on two lines. */
  const broken = () =>
    page.evaluate(() => {
      const found: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        for (const { 0: token, index } of node.data.matchAll(/\S+/g)) {
          if (token.length > 14 || !/-/.test(token) || !/\d/.test(token)) continue;
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + token.length);
          const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
          if (lines.size > 1) found.push(node.data);
        }
      }
      return found;
    });

  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const where = `${String(width)} px`;
    await expect(panes(page)).toHaveAttribute(
      'data-layout',
      width === 1440 ? 'three' : width === 820 ? 'two' : 'one',
    );
    const [head, state] = [await title.boundingBox(), await runStatus(page).boundingBox()];
    if (head === null || state === null) throw new Error('No header');
    if (width >= 820) {
      const lines = await title.evaluate(
        (element) =>
          element.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(element).lineHeight),
      );
      expect(lines, `${where}, the title is on one line`).toBeLessThan(1.5);
    }
    if (width === 1440) expect(state.y, where).toBeLessThan(head.y + head.height);
    else expect(state.y, where).toBeGreaterThanOrEqual(head.y + head.height);
    for (const pane of ['Record', 'Activity', 'Case'] as const) {
      if (pane !== 'Case' || width < 780) await showPane(page, pane);
      expect(await broken(), `${where}, ${pane}`).toEqual([]);
      expect(await pageScrollsSideways(page), `${where}, ${pane}`).toBe(false);
    }
    await button(card(page, 'Refund the shipping fee'), 'Approve').click();
    await expect(confirmation(page, REFUND)).toBeVisible();
    expect(await broken(), `${where}, dialog`).toEqual([]);
    await page.keyboard.press('Escape');
  }

  await approveCard(page, 'Refund the shipping fee');
  await expect(result(page)).toContainText('ORD-8F3A21');
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(panes(page)).toHaveAttribute('data-layout', width === 1440 ? 'three' : 'one');
    expect(await broken(), `${String(width)} px, result notice`).toEqual([]);
    expect(await pageScrollsSideways(page), `${String(width)} px, result notice`).toBe(false);
  }
  await page.context().close();
});

test('HG-1001 shows no code, ISO date or US date in the case, its log or its replay', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 1440);
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await ask(page);

  const expectReadable = async (where: string) => {
    await expect(page.getByText('Out for delivery', { exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Order', exact: true })).toHaveCount(3);
    await expect(page.getByText('6.00 USD', { exact: true })).toBeVisible();
    await expect(card(page, 'Refund the shipping fee')).toContainText(REFUND);
    const shown = await page.locator('body').innerText();
    expect(shown, where).toContain('13 Nov 2026, 08:10 UTC');
    expect(shown, where).toContain('20 November 2026');
    const raw = [
      /\b[a-z]+_[a-z_]+\b/g,
      /\b\d{4}-\d{2}-\d{2}/g,
      /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2},? \d{4}/g,
      /\b\d{1,2}:\d{2}\s?[AP]M\b/gi,
      /[$€£]\s?\d/g,
    ].flatMap((pattern) => shown.match(pattern) ?? []);
    expect(raw, where).toEqual([]);
  };

  for (const pane of ['Case view', 'Record', 'Activity']) {
    await expect(page.getByRole('region', { name: pane, exact: true })).toBeVisible();
  }
  await expectReadable('case page');

  await page.getByRole('link', { name: 'Log and replay' }).click();
  await page
    .getByRole('list', { name: 'Steps' })
    .getByRole('button', { name: /^Published the case view/ })
    .last()
    .click();
  await expectReadable('log and replay');
  await page.context().close();
});

test('the record pane says which rows the agent saw and that the customer’s message was cut', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 1440);
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  const read = page.getByRole('list', { name: 'What the agent read' }).getByRole('listitem');
  await expect(read.filter({ hasText: 'Shipment events' })).toHaveText('Shipment events7 rows');

  await stubLookups(page);
  await page.reload();

  await expect(read.filter({ hasText: 'Shipment events' })).toHaveText(
    'Shipment events21 rowsThe agent saw the newest 20',
  );
  await expect(read.filter({ hasText: 'Case details' })).toHaveText(
    "Case details1 rowThe customer's message was cut. The agent did not read all of it",
  );
  await expect(read.filter({ hasText: 'Customer history' })).toHaveText('Customer history3 rows');
  await page.setViewportSize({ width: 390, height: 844 });
  await showPane(page, 'Record');
  await expectNoSeriousViolations(page, 'record pane, 390 px');
  expect(await pageScrollsSideways(page)).toBe(false);
  await page.context().close();
});

for (const width of [1440, 390]) {
  test(`a refund that was done is named on the card when it is proposed again at ${String(width)} px`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const page = await openPage(browser, width);
    await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
    await ask(page);
    await approveCard(page, 'Refund the shipping fee');
    await expect(result(page)).toHaveText(`Success: Done: ${REFUND}.`);
    await expect(card(page, 'Refund the shipping fee')).toHaveCount(0);

    await ask(page);
    const refund = card(page, 'Refund the shipping fee');
    const said = new RegExp(
      `^Already done on \\d{1,2} [A-Z][a-z]{2} \\d{4}, \\d{2}:\\d{2} UTC: ${REFUND}\\. It cannot be requested again\\.$`,
    );
    const reason = refund.getByText(said);
    await expect(reason).toBeVisible();
    await expect(refund.getByRole('button')).toHaveCount(0);
    await expect(refund).not.toContainText('Effect, written by the server');
    await expect(readingLine(page)).toHaveText(`Decide: ${REPLY}`);
    await expectNoSeriousViolations(page, `already done, ${String(width)} px`);

    const words = await reason.innerText();
    await showPane(page, 'Record');
    await expect(page.getByRole('list', { name: 'Proposed actions' })).toContainText(words);
    const requests = page.getByRole('list', { name: 'Requests' }).getByRole('listitem');
    await expect(requests).toHaveCount(1);
    await expect(requests).toContainText(REFUND);
    await expect(requests).toContainText('Status: Done');
    await page.context().close();
  });
}

test('a rejected proposal is a decision of a person, in both open tabs, the replay and after a next run', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const why = 'The photos show an older crack.\n<b>Not our fault</b>';
  const page = await openPage(browser, 1440);
  await openCase(page, USERS.tier1.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  const draft = page.getByLabel('Draft text');
  await draft.fill('My own words.');

  const other = await openPage(browser, 390);
  await openCase(other, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await expect(button(card(other, 'Refund the shipping fee'), 'Reject')).toBeVisible();

  const started: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') started.push(new URL(request.url()).pathname);
  });
  await button(card(page, 'Refund the shipping fee'), 'Reject').click();
  const dialog = page.getByRole('dialog', { name: 'Reject this proposal?' });
  await dialog.getByLabel('Reason').fill(why);
  await button(dialog, 'Reject proposal').dblclick();

  await expect(result(page)).toHaveText(
    `Information: Proposal rejected: ${REFUND}. Your reason is stored. Nothing ran, and no run was started.`,
  );
  const NEXT_RUN = 'The agent is told about this when you start the next run.';
  const REPLY_WARNING =
    'Check the reply in this view before you send it. It was written before this decision and may still promise this action.';
  const rejectedIn = (scope: Page) => scope.getByRole('group', { name: 'Decided by a person' });
  for (const [scope, where] of [
    [page, 'the tab that rejected it'],
    [other, 'the tab of another person'],
  ] as const) {
    const decided = rejectedIn(scope);
    await expect(decided, where).toBeVisible({ timeout: 25_000 });
    await expect(decided, where).toContainText(REFUND);
    await expect(decided, where).toContainText(`Rejected by ${USERS.tier1.name}`);
    await expect(decided, where).toContainText('<b>Not our fault</b>');
    await expect(decided, where).toContainText(NEXT_RUN);
    await expect(decided.getByText(REPLY_WARNING), where).toBeVisible();
    await expect(card(scope, 'Refund the shipping fee'), where).toHaveCount(0);
    await expect(readingLine(scope), where).toHaveText(
      `Read first: 1 warning. Then decide: ${REPLY}`,
    );
    await expectNoSeriousViolations(scope, where);
    expect(await pageScrollsSideways(scope), where).toBe(false);
  }
  await expect(draft).toHaveValue('My own words.');
  await expect(runStatus(page)).toHaveText('Ready for you to review');
  expect(started.filter((path) => path.endsWith('/actions/decline'))).toHaveLength(1);
  expect(started.filter((path) => /\/(messages|interactions)$/.test(path))).toEqual([]);

  await page.reload();
  await expect(rejectedIn(page)).toContainText(NEXT_RUN);

  await other.setViewportSize({ width: 1440, height: 844 });
  const caseUrl = other.url();
  await other.goto(`${caseUrl}/log`);
  const steps = other.getByRole('list', { name: 'Steps' }).getByRole('button');
  await expect(steps.last()).toContainText(`Rejected the proposal: ${REFUND}`);
  await steps.nth(-2).click();
  await expect(card(other, 'Refund the shipping fee')).toBeVisible();
  await expect(rejectedIn(other)).toHaveCount(0);
  await steps.last().click();
  await expect(rejectedIn(other)).toContainText('The photos show an older crack.');
  await expect(rejectedIn(other)).not.toContainText(NEXT_RUN);
  await expect(other.getByText(REPLY_WARNING)).toHaveCount(0);

  await ask(page);
  await expect(card(page, 'Refund the shipping fee')).toBeVisible();
  await expect(page.getByText(REPLY_WARNING)).toHaveCount(0);
  await approveCard(page, 'Refund the shipping fee');
  await expect(result(page)).toHaveText(`Success: Done: ${REFUND}.`);
  await showPane(page, 'Record');
  await expect(page.getByRole('list', { name: 'Rejected proposals' })).toContainText(
    `Proposal rejected by ${USERS.tier1.name}`,
  );
  await other.context().close();
  await page.context().close();
});

const weekdays = (page: Page) =>
  page.getByRole('list', { name: 'Weekdays after the promise' }).getByRole('listitem');

async function expectLatePeriod(page: Page, where: string): Promise<void> {
  await expect(weekdays(page), where).toHaveText([
    '1 Mon 23 November 2026Mon 23 Nov',
    '2 Tue 24 November 2026Tue 24',
    '3 Wed 25 November 2026Wed 25',
    '4 Thu 26 November 2026Thu 26',
    '5 Fri 27 November 2026Fri 27',
    '6 Mon 30 November 2026Mon 30',
  ]);
  await expect(page.locator('[data-promise]'), where).toHaveText('Promised 20 Nov');
  await expect(page.locator('[data-late-period]'), where).toHaveText('10 calendar days late');
}

test('HG-1001 shows six weekdays, the promise and the late period, after a reload and in the replay', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 1440);
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  await expectLatePeriod(page, 'after the run');
  await expect(
    page.getByText(
      'Promised 20 November 2026, between entries 4 and 5. From there to entry 7, the delivery: 10 calendar days late.',
    ),
  ).toBeAttached();

  await page.reload();
  await expectLatePeriod(page, 'after a reload');

  await page.getByRole('link', { name: 'Log and replay' }).click();
  await page
    .getByRole('list', { name: 'Steps' })
    .getByRole('button', { name: /^Published the case view/ })
    .last()
    .click();
  await expectLatePeriod(page, 'replay');
  await page.context().close();
});

/** Labels of the time scale that lie over each other, over a scan, over the line or outside. */
const coveredLabels = (page: Page) =>
  page.locator('[data-view] svg:has([data-promise])').evaluate((svg) => {
    const parts = [
      ...[...svg.querySelectorAll('[data-promise] text, [data-late-period] text')].map((node) => ({
        name: node.textContent,
        label: true,
        box: node.getBoundingClientRect(),
      })),
      ...[...svg.querySelectorAll('circle')].map((node, at) => ({
        name: `scan ${String(at + 1)}`,
        label: false,
        box: node.getBoundingClientRect(),
      })),
      ...[...svg.querySelectorAll('[data-promise] line')].map((node) => ({
        name: 'line',
        label: false,
        box: node.getBoundingClientRect(),
      })),
    ];
    const holder = svg.getBoundingClientRect();
    return parts.flatMap((a, at) => [
      ...(a.label && (a.box.left < holder.left - 10 || a.box.right > holder.right + 10)
        ? [`${a.name} is outside`]
        : []),
      ...parts
        .slice(at + 1)
        .filter(
          ({ box }) =>
            a.box.left < box.right &&
            box.left < a.box.right &&
            a.box.top < box.bottom &&
            box.top < a.box.bottom,
        )
        .map((b) => `${a.name} and ${b.name}`),
    ]);
  });

/** All boxes are equally wide, no text leaves its box, and the rows hold `rows` boxes each. */
async function expectEvenBoxes(page: Page, where: string, rows?: readonly number[]): Promise<void> {
  const boxes = await weekdays(page).evaluateAll((items) =>
    items.map((item) => {
      const box = item.getBoundingClientRect();
      const texts = [...item.querySelectorAll('span:not(.sr-only)')].map((node) =>
        node.getBoundingClientRect(),
      );
      return {
        width: box.width,
        top: Math.round(box.top),
        spills: texts.some(({ left, right }) => left < box.left || right > box.right),
      };
    }),
  );
  const widths = boxes.map(({ width }) => width);
  expect(Math.max(...widths) - Math.min(...widths), `${where}, one width`).toBeLessThan(0.5);
  expect(
    boxes.filter(({ spills }) => spills),
    `${where}, text in its box`,
  ).toEqual([]);
  if (rows === undefined) return;
  const tops = [...new Set(boxes.map(({ top }) => top))];
  expect(
    tops.map((row) => boxes.filter(({ top }) => top === row).length),
    `${where}, boxes in a row`,
  ).toEqual(rows);
}

test('six weekdays fit on one row and ten keep one width, over a month and a year', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 1440);
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  await expect(weekdays(page)).toHaveCount(6);
  await expectEvenBoxes(page, '1440 px', [6]);
  await page.setViewportSize({ width: 1425, height: 844 });
  await expectEvenBoxes(page, '1440 px less a scroll bar', [6]);

  await stubTenWeekdays(page);
  await questionWeekday(page, '2027-01-01');
  await page.reload();
  await expect(weekdays(page)).toHaveCount(10);
  await expect(weekdays(page).locator('[aria-hidden="true"]')).toHaveText([
    'Tue 22 Dec',
    'Wed 23',
    'Thu 24',
    'Fri 25',
    'Mon 28',
    'Tue 29',
    'Wed 30',
    'Thu 31',
    'Fri 1 Jan',
    'Mon 4',
  ]);
  await expect(weekdays(page).nth(8)).toHaveText('9 Fri 1 January 2027Fri 1 Jan Questioned');
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(panes(page)).toHaveAttribute('data-layout', width === 1440 ? 'three' : 'one');
    await expectEvenBoxes(page, `ten, ${String(width)} px`);
    expect(await pageScrollsSideways(page), String(width)).toBe(false);
    await expectNoSeriousViolations(page, `ten weekdays, ${String(width)} px`);
  }
  await page.context().close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`a questioned weekday and the late period fit every width and pass axe in the ${theme} theme`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const page = await openPage(browser, 1440, { theme });
    await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
    await ask(page);
    await questionWeekday(page);
    await page.reload();
    await expect(weekdays(page)).toHaveCount(6);
    await expect(weekdays(page).filter({ hasText: 'Questioned' })).toHaveText(
      '4 Thu 26 November 2026Thu 26 Questioned',
    );
    await expect(page.getByRole('group', { name: "The agent's question" })).toHaveText(
      `The agent's question26 November 2026: ${QUESTION}`,
    );

    for (const width of [1440, 780, 390, 320]) {
      const where = `${theme}, ${String(width)} px`;
      await page.setViewportSize({ width, height: 844 });
      await expect(panes(page)).toHaveAttribute('data-layout', width === 1440 ? 'three' : /./);
      await showPane(page, 'Case');
      await expect(page.locator('[data-late-period]')).toBeVisible();
      expect(await coveredLabels(page), where).toEqual([]);
      await expectEvenBoxes(page, where, width === 1440 ? [6] : undefined);
      expect(await pageScrollsSideways(page), where).toBe(false);
      await expectNoSeriousViolations(page, where);
    }

    await tabTo(page, readingLine(page).getByRole('link', { name: REFUND }));
    await page.keyboard.press('Enter');
    await expectReached(page, passageOf(page, 'Refund the shipping fee'), 'past the weekdays');
    await tabTo(page, button(card(page, 'Refund the shipping fee'), 'Approve'));
    await page.context().close();
  });
}

test('the time scale stays readable with forced colours', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await openPage(browser, 390, { forcedColors: 'active' });
  await openCase(page, USERS.manager.email, JOURNEY_CASES.lateDelivery);
  await ask(page);
  const strip = page.locator('[data-view] svg');
  await expect(strip.locator('circle')).toHaveCount(7);
  const seen = await strip.evaluate((svg) => {
    const paint = (selector: string, property: 'fill' | 'stroke') => {
      const element = svg.querySelector(selector);
      return element === null ? '' : getComputedStyle(element)[property];
    };
    const boxes = [...svg.querySelectorAll('circle')].map((node) => node.getBoundingClientRect());
    return {
      hidden: svg.closest('[aria-hidden="true"]') !== null,
      line: paint('line', 'stroke'),
      ring: paint('circle', 'stroke'),
      disc: paint('circle', 'fill'),
      number: paint('text', 'fill'),
      overlap: boxes.some((box, at) => at > 0 && box.left < (boxes[at - 1]?.right ?? 0)),
    };
  });
  expect(seen).toMatchObject({ hidden: true, overlap: false });
  for (const ink of [seen.line, seen.ring, seen.number]) expect(ink).not.toBe(seen.disc);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoSeriousViolations(page, `forced colours, ${String(width)} px`);
  }
  await page.context().close();
});
