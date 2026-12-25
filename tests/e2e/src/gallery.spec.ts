import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

import { fontFaults } from './font-faults';
import { expect, test } from './policy-watch';

const GALLERY = '/dev/components';

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
    );
  expect(serious).toEqual([]);
}

async function tabTo(page: Page, target: Locator, limit = 150): Promise<void> {
  for (let presses = 0; presses < limit; presses++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error(`Not reachable with ${String(limit)} Tab presses`);
}

test.describe('component gallery (development only)', () => {
  test('renders every component from stubs, with no API calls and no serious axe violations', async ({
    page,
  }) => {
    const apiRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
    });

    await page.goto(GALLERY);
    await expect(page.getByRole('heading', { level: 1, name: 'Component gallery' })).toBeVisible();
    await expect(page.getByText('Stoneware mug')).toBeVisible();
    await expect(page.getByText('Label created')).toBeVisible();
    await expect(page.getByText(/Refunds \$8\.50/)).toBeVisible();
    await expect(page.getByText('Late delivery refunds')).toHaveCount(0);

    const priceCell = page.getByRole('cell', { name: '$18.00' });
    expect(
      await priceCell.evaluate((element) => getComputedStyle(element).fontVariantNumeric),
    ).toBe('normal');
    const warningBadge = page.locator('span').getByText('Late delivery', { exact: true });
    expect(await warningBadge.evaluate((element) => getComputedStyle(element).borderTopColor)).toBe(
      'rgb(181, 121, 0)',
    );

    await expectNoSeriousViolations(page);
    expect(apiRequests).toEqual([]);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`the catalog and shared components pass axe in the ${theme} theme, dialogs open`, async ({
      page,
      baseURL,
    }) => {
      await page.context().addCookies([{ name: 'cl-theme', value: theme, url: baseURL ?? '' }]);
      // axe reads computed colours, so a colour transition must not be caught halfway.
      await page.emulateMedia({
        colorScheme: theme === 'light' ? 'dark' : 'light',
        reducedMotion: 'reduce',
      });
      await page.goto(GALLERY);
      await expect(page.getByRole('list', { name: 'Logged events' })).toContainText('unsupported', {
        timeout: 30_000,
      });
      await expect(page.getByText(/Refunds \$8\.50/)).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(
        page.getByRole('radio', { name: theme === 'light' ? 'Light' : 'Dark' }),
      ).toBeChecked();
      const shared = page.getByRole('region', { name: 'Shared components' });
      await expect(
        shared.getByText('Only a manager can approve a refund above USD 100.00.'),
      ).toBeVisible();
      await expectNoSeriousViolations(page);

      for (const [opener, title] of [
        ['Open the example dialog', 'Approve this refund?'],
        ['Open the reason dialog', 'Reject this request?'],
      ] as const) {
        await shared.getByRole('button', { name: opener }).click();
        const dialog = page.getByRole('dialog', { name: title });
        await expect(dialog).toBeVisible();
        await expectNoSeriousViolations(page);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      }
    });
  }

  test('every catalog component draws mono only at the weights shipped, and nothing is faked', async ({
    page,
  }) => {
    await page.goto(GALLERY);
    await expect(page.getByRole('list', { name: 'Logged events' })).toContainText('unsupported', {
      timeout: 30_000,
    });
    await expect(page.getByText(/Refunds \$8\.50/)).toBeVisible();
    expect(await fontFaults(page)).toEqual([]);
  });

  for (const width of [1280, 390]) {
    test(`a key-value list ${width > 640 ? 'aligns each label and value on the first baseline' : 'stacks each value under its label'} at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(GALLERY);
      const list = page.getByRole('region', { name: 'Order facts' });
      await expect(list.getByText('Tracking')).toBeVisible();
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
          const [termBox, valueBox] = [term, value].map((element) =>
            element.getBoundingClientRect(),
          );
          return {
            label: term.textContent,
            termBaseline: firstBaseline(term),
            valueBaseline: firstBaseline(value),
            termRight: termBox?.right ?? 0,
            termBottom: termBox?.bottom ?? 0,
            valueLeft: valueBox?.left ?? 0,
            valueTop: valueBox?.top ?? 0,
          };
        });
      });
      expect(rows).toHaveLength(7);
      for (const row of rows) {
        if (width > 640) {
          expect(row.valueLeft, row.label).toBeGreaterThan(row.termRight);
          expect(Math.abs(row.valueBaseline - row.termBaseline), row.label).toBeLessThan(0.5);
        } else {
          expect(row.valueTop, row.label).toBeGreaterThanOrEqual(row.termBottom - 0.5);
        }
      }
    });
  }

  test('approves an action and requests a draft revision with the keyboard only', async ({
    page,
  }) => {
    await page.goto(GALLERY);
    const log = page.getByRole('list', { name: 'Logged events' });
    // Hydrated: only a client effect logs the unsupported Chart. A cold dev server compiles the
    // route and hydrates the development bundle in every parallel worker first, which can take
    // longer than the default 5 s.
    await expect(log).toContainText('unsupported', { timeout: 30_000 });

    const approval = page.getByRole('region', { name: 'Refund the shipping fee' });
    const approve = approval.getByRole('button', { name: 'Approve' });
    await expect(approve).toBeEnabled();
    await tabTo(page, approve);
    await expect(approve).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(log).toContainText('action · approval.approve');
    await expect(approval.getByRole('status')).toHaveText(/Approval sent/);

    const escalation = page.getByRole('region', { name: 'Escalate to tier 2' });
    await expect(escalation.getByText(/Effect summary unavailable/)).toBeVisible();
    await expect(escalation.getByRole('button', { name: 'Approve' })).toBeDisabled();

    const draft = page.getByRole('region', { name: 'Reply to customer' });
    const editor = draft.getByLabel('Draft text');
    await tabTo(page, editor);
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Thank you!');
    await expect(draft.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
    await page.keyboard.press('Tab');
    await expect(draft.getByRole('button', { name: 'Request revision' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(log).toContainText('agent · draft.revise');
    await expect(log).toContainText('Thank you!');
  });
});
