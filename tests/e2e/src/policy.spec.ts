import type { Page, Response } from '@playwright/test';

import { expect, test } from './policy-watch';
import {
  HARNESS_URL,
  JOURNEY_CASES,
  JOURNEY_SCENARIOS,
  MANAGER_EMAIL,
  SEED_PASSWORD,
  WEB_ORIGIN,
} from './runs-setup';

/**
 * The page policy on the production build (`next start`): every page a journey reaches has it,
 * with a new nonce each time, and nothing runs that the page did not send with that nonce.
 */

const NONCE = "'nonce-([A-Za-z0-9+/]+={0,2})'";
const ENFORCED = new RegExp(
  `^default-src 'self'; script-src ${NONCE} 'strict-dynamic'; style-src 'self' 'nonce-\\1'; connect-src 'self'; img-src 'none'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'$`,
);

const PLANTED = `<script>window.__planted = 'script'</script><img src="x" onerror="window.__planted = 'handler'">`;

/** Checks the headers of a document and returns its nonce. */
function expectPagePolicy(response: Response | null, status = 200): string {
  expect(response?.status()).toBe(status);
  const headers = response?.headers() ?? {};
  const policy = headers['content-security-policy'] ?? '';
  expect(policy).toMatch(ENFORCED);
  expect(headers['content-security-policy-report-only']).toBeUndefined();
  expect(headers).toMatchObject({
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    'x-frame-options': 'DENY',
    'permissions-policy': expect.stringContaining('camera=()'),
  });
  expect(headers['cache-control']).toContain('no-store');
  return ENFORCED.exec(policy)?.[1] ?? '';
}

async function signIn(page: Page): Promise<void> {
  expectPagePolicy(await page.goto('/sign-in'));
  await page.getByLabel('Email').fill(MANAGER_EMAIL);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
}

const planted = (page: Page) =>
  page.evaluate(() => (window as unknown as { __planted?: string }).__planted ?? null);

test.beforeEach(async ({ request }) => {
  const reset = await request.get(`${HARNESS_URL}/reset`, {
    params: { scenarios: JOURNEY_SCENARIOS, history: 'false' },
    timeout: 120_000,
  });
  expect(reset.ok(), 'the harness reset the e2e database').toBe(true);
});

test('every page a journey reaches, not-found and the error page carry the policy and break none of it', async ({
  page,
}) => {
  expectPagePolicy(await page.goto('/'));
  await signIn(page);
  const listed = await page.request.get('/api/v1/cases');
  const { items } = (await listed.json()) as { items: { id: string; externalRef: string }[] };
  const caseId = items.find((item) => item.externalRef === JOURNEY_CASES.closed)?.id ?? '';

  for (const [path, heading] of [
    ['/cases', 'Cases'],
    [`/cases/${caseId}`, null],
    [`/cases/${caseId}/log`, null],
    ['/approvals', 'Approvals'],
    ['/audit', null],
    ['/policies', null],
    ['/settings', null],
    ['/usage', null],
  ] as const) {
    expectPagePolicy(await page.goto(path));
    if (heading) await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }

  expectPagePolicy(await page.goto('/no-such-page'), 404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();

  // A date past year 9999 has no four-digit day, so the usage screen throws while it renders.
  await page.clock.setFixedTime(new Date('+010000-01-01T00:00:00.000Z'));
  const logged: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') logged.push(message.text());
  });
  expectPagePolicy(await page.goto('/usage'));
  await expect(page.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect.poll(() => logged.join('\n'), 'the error reaches the console').toMatch(/Error/);

  // The error takes one page away, and the way to the others stays.
  const menu = page.getByRole('navigation', { name: 'Main' });
  await menu.getByRole('link', { name: 'Policies' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible();
});

test('each document gets a new nonce, on every script the page sends', async ({ page }) => {
  const read = async () => {
    const response = await page.request.get('/sign-in');
    const nonce = ENFORCED.exec(response.headers()['content-security-policy'] ?? '')?.[1];
    return { nonce, html: await response.text() };
  };
  const first = await read();
  const second = await read();

  expect(first.nonce).toBeTruthy();
  expect(second.nonce).toBeTruthy();
  expect(first.nonce).not.toBe(second.nonce);
  for (const { nonce, html } of [first, second]) {
    const scripts = html.match(/<script\b[^>]*>/g) ?? [];
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) expect(script).toContain(`nonce="${String(nonce)}"`);
  }
});

test('a static file is not sniffed and carries no page policy', async ({ page }) => {
  const html = await (await page.request.get('/sign-in')).text();
  const src = /<script\b[^>]*\ssrc="([^"]+)"/.exec(html)?.[1] ?? '';
  const asset = await page.request.get(src);

  expect(asset.status()).toBe(200);
  expect(asset.headers()['x-content-type-options']).toBe('nosniff');
  expect(asset.headers()['content-security-policy']).toBeUndefined();
});

test('an inline script planted without the nonce does not run and is reported', async ({
  page,
  policyViolations,
}) => {
  await page.route(`${WEB_ORIGIN}/sign-in`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      '</body>',
      "<script>window.__planted = 'script'</script></body>",
    );
    await route.fulfill({ response, body });
  });

  expectPagePolicy(await page.goto('/sign-in'));
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect.poll(() => policyViolations.length).toBe(1);

  expect(await planted(page)).toBeNull();
  expect(policyViolations.splice(0)).toEqual([
    expect.objectContaining({
      directive: 'script-src-elem',
      blocked: 'inline',
      disposition: 'enforce',
    }),
  ]);
});

test('customer and model text holding a script and an event handler is shown as text and runs nothing', async ({
  page,
}) => {
  await page.route(
    (url) => url.pathname === '/api/v1/cases',
    async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { items: { externalRef: string; subject: string }[] };
      for (const item of body.items) {
        if (item.externalRef === JOURNEY_CASES.lateDelivery) item.subject = PLANTED;
      }
      await route.fulfill({ response, json: body });
    },
  );
  await signIn(page);
  const link = page.getByRole('link', { name: new RegExp(`^${JOURNEY_CASES.lateDelivery}:`) });
  await expect(link).toHaveText(PLANTED);
  await expect(link).toHaveAccessibleName(`${JOURNEY_CASES.lateDelivery}: ${PLANTED}`);

  await link.click();
  await page.getByLabel('Question for the agent').fill('Why is this case open?');
  await page.getByRole('button', { name: 'Investigate' }).click();
  await expect(page.getByRole('status', { name: 'Run status' })).toHaveText(
    'Ready for you to review',
    {
      timeout: 30_000,
    },
  );

  let titles = 0;
  const plant = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(plant);
    else if (value !== null && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      for (const [key, inner] of Object.entries(record)) {
        if (key === 'title' && typeof inner === 'string') {
          record[key] = PLANTED;
          titles += 1;
        } else plant(inner);
      }
    }
  };
  await page.route('**/api/v1/sessions/*/snapshot', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { surface: unknown };
    plant(body.surface);
    await route.fulfill({ response, json: body });
  });
  await page.reload();

  await expect(page.getByText(PLANTED, { exact: true }).first()).toBeVisible();
  expect(titles).toBeGreaterThan(0);
  expect(await planted(page)).toBeNull();
});

test('the app cannot be shown in a frame on another origin', async ({ page }) => {
  // Another origin on this machine: Chrome would not let a public one load 127.0.0.1 at all.
  const framer = new URL('/framer', WEB_ORIGIN.replace('127.0.0.1', 'localhost')).toString();
  const control = `${WEB_ORIGIN}/framing-control`;
  await page.route(framer, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<iframe title="app" src="${WEB_ORIGIN}/sign-in"></iframe><iframe title="control" src="${control}"></iframe>`,
    }),
  );
  await page.route(control, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Framed without the headers</h1>' }),
  );
  const served: Record<string, string>[] = [];
  await page.route(`${WEB_ORIGIN}/sign-in`, async (route) => {
    const response = await route.fetch();
    served.push(response.headers());
    await route.fulfill({ response });
  });

  await page.goto(framer);

  await expect(
    page.frameLocator('iframe[title="control"]').getByRole('heading', {
      name: 'Framed without the headers',
    }),
  ).toBeVisible();
  await expect.poll(() => served.length).toBe(1);
  expect(served[0]?.['content-security-policy']).toMatch(ENFORCED);
  expect(served[0]?.['x-frame-options']).toBe('DENY');
  await expect
    .poll(() => page.frames().map((frame) => frame.url()))
    .toContainEqual(expect.stringMatching(/^chrome-error:/));
  await expect(
    page.frameLocator('iframe[title="app"]').getByRole('heading', { name: 'Sign in' }),
  ).toHaveCount(0);
});
