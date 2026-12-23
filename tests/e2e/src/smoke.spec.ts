import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './policy-watch';

test('next dev adds only its own needs to the page policy', async ({ page }) => {
  const response = await page.goto('/');

  expect(response?.headers()['content-security-policy']).toMatch(
    /script-src 'nonce-[^']+' 'strict-dynamic' 'unsafe-eval'; style-src 'self' 'unsafe-inline';.* font-src 'self';/,
  );
});

test('placeholder page identifies CaseLens', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('CaseLens');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Agentic case resolution for support teams',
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

test('placeholder page has no detectable accessibility violations', async ({ page }) => {
  await page.goto('/');

  const results = await new AxeBuilder({ page }).analyze();

  expect(results.violations).toEqual([]);
});
