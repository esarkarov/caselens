import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

import { expect, test } from './policy-watch';

const GALLERY = '/dev/components';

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
    ).toBe('tabular-nums');

    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations
      .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      .map(
        (violation) =>
          `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
      );
    expect(serious).toEqual([]);
    expect(apiRequests).toEqual([]);
  });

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
