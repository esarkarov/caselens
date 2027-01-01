import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './policy-watch';

test('next dev adds only its own needs to the page policy', async ({ page }) => {
  const response = await page.goto('/');

  expect(response?.headers()['content-security-policy']).toMatch(
    /script-src 'nonce-[^']+' 'strict-dynamic' 'unsafe-eval'; style-src 'self' 'unsafe-inline';.* font-src 'self';/,
  );
});

test('homepage identifies CaseLens', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('CaseLens');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'An agent investigates the case. A person decides it.',
  );
});

test('liveness endpoint is reachable through the web origin', async ({ request }) => {
  const response = await request.get('/api/v1/healthz', {
    headers: { 'x-request-id': 'e2e-smoke' },
  });

  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
  expect(response.headers()['x-request-id']).toBe('e2e-smoke');
});

test('a new visitor who opens the case list from the homepage signs in without a message', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('link', { name: 'Open the case list' }).first().click();

  // The first page of the suite waits for the development server to compile it.
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByText(/session ended|signed out/i)).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
});

test('homepage passes axe in both themes, fits 320 px, asks the API nothing and leads to sign-in', async ({
  page,
  context,
}) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) {
      apiRequests.push(request.url());
    }
  });

  for (const theme of ['light', 'dark']) {
    await context.addCookies([{ name: 'cl-theme', value: theme, domain: '127.0.0.1', path: '/' }]);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, theme).toEqual([]);
  }

  await page.setViewportSize({ width: 320, height: 720 });
  await page.reload({ waitUntil: 'networkidle' });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
  expect(apiRequests).toEqual([]);

  await page.getByRole('main').getByRole('link', { name: 'Open the case list' }).first().click();
  await expect(page).toHaveURL(/\/sign-in(\?|$)/);
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
});
