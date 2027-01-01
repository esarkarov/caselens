import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';

import AxeBuilder from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';

import { accountButton, signOut, signOutQuestion } from './account-menu';
import type { StreamRecord } from './harness/server';
import { expect, test } from './policy-watch';
import {
  CASES,
  HARNESS_URL,
  MANAGER_EMAIL,
  SCENARIOS,
  SCENARIOS_FOR_RETRY,
  SEED_PASSWORD,
  USERS,
  WEB_ORIGIN,
} from './runs-setup';
import { showPane } from './workspace-panes';

const investigation = (page: Page) => page.getByTestId('investigation');
const runStatus = (page: Page) => page.getByRole('status', { name: 'Run status' });
const connection = (page: Page) => page.getByRole('status', { name: 'Connection' });
const phases = (page: Page) => page.getByRole('list', { name: 'Phase list' });
const tools = (page: Page) => page.getByRole('list', { name: 'Tool list' });
const button = (page: Page, name: string) => page.getByRole('button', { name });
const caption = (page: Page) => page.getByTestId('case-view-caption');

const AGENT_CAPTION = 'Composed by the AI agent. The server checked its form, not its claims.';
const CASELENS_CAPTION = 'Made by CaseLens from the case record.';

const lastSeq = async (page: Page) =>
  Number(await investigation(page).getAttribute('data-last-seq'));

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_value, index) => from + index);

async function harness(
  request: APIRequestContext,
  action: string,
  params: Record<string, string> = {},
): Promise<void> {
  const response = await request.get(`${HARNESS_URL}/${action}`, { params, timeout: 60_000 });
  expect(response.ok(), `harness ${action}`).toBe(true);
}

async function streamsOf(request: APIRequestContext, sessionId: string): Promise<StreamRecord[]> {
  const response = await request.get(`${HARNESS_URL}/streams`, { params: { session: sessionId } });
  return (await response.json()) as StreamRecord[];
}

/** Signs in through the UI, opens the case from the list and leaves it with no active run. */
async function openCase(page: Page, externalRef: string): Promise<string> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(MANAGER_EMAIL);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();

  const session = page.waitForResponse((response) =>
    /\/api\/v1\/cases\/[^/]+\/session$/.test(response.url()),
  );
  await page.getByRole('link', { name: new RegExp(`^${externalRef}:`) }).click();
  const { session: opened } = (await (await session).json()) as { session: { id: string } };
  await expect(investigation(page)).toBeVisible();

  // A retried test finds what its earlier attempt left behind.
  const cancel = button(page, 'Cancel run');
  if (await cancel.isVisible()) {
    await cancel.click();
    await expect(cancel).toBeHidden();
  }
  await expect(investigation(page)).toHaveAttribute('data-connection', 'closed');
  return opened.id;
}

async function ask(page: Page, question = 'Why is this case open?'): Promise<void> {
  await showPane(page, 'Activity');
  await page.getByLabel('Question for the agent').fill(question);
  await button(page, 'Investigate').click();
}

/** Starts a run that stalls while gathering and waits until the browser follows it live. */
async function startStalledRun(page: Page): Promise<number> {
  const before = await lastSeq(page);
  await ask(page);
  await expect(phases(page)).toContainText('Gathering case facts');
  await expect(investigation(page)).toHaveAttribute('data-connection', 'live');
  await expect(investigation(page)).toHaveAttribute('data-last-seq', String(before + 2));
  return before;
}

interface RawStream {
  readonly status: number | undefined;
  readonly headers: IncomingHttpHeaders;
  readonly firstEventWhileOpen: string;
}

/** Reads the stream as a client that accepts compression, and reports what arrived while open. */
async function readRaw(url: string, cookie: string): Promise<RawStream> {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(
      url,
      { headers: { cookie, 'accept-encoding': 'gzip, deflate, br' } },
      (response) => {
        let received = '';
        response.on('data', (chunk: Buffer) => {
          received += chunk.toString('latin1');
          if (!received.includes('event: run.phase') || response.complete) return;
          resolve({
            status: response.statusCode,
            headers: response.headers,
            firstEventWhileOpen: received,
          });
          outgoing.destroy();
        });
        response.on('end', () => {
          reject(new Error('the response ended before it showed an event'));
        });
      },
    );
    outgoing.setTimeout(5_000, () => {
      outgoing.destroy(new Error('nothing arrived within 5 s: the stream is being held back'));
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}

/** Strips the view and the history from every snapshot, so only the stream can show them. */
async function onlyTheStreamShowsTheRun(page: Page): Promise<void> {
  await page.route('**/api/v1/sessions/*/snapshot', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...body, surface: null, activity: [] } });
  });
}

test('a run streams to completion and renders its case view', async ({ page, request }) => {
  await onlyTheStreamShowsTheRun(page);
  const sessionId = await openCase(page, CASES.happy);
  const before = await lastSeq(page);
  const already = (await streamsOf(request, sessionId)).length;

  await ask(page);

  // The first run of the suite waits for the development server to compile what it opens.
  await expect(runStatus(page)).toHaveText('Ready for you to review', { timeout: 15_000 });
  await expect(caption(page)).toHaveText(AGENT_CAPTION);
  await expect(investigation(page)).toHaveAttribute('data-connection', 'closed');
  await expect(connection(page)).toBeEmpty();
  await page.getByText('Technical details').click();
  await expect(tools(page).getByRole('listitem')).toHaveCount(6);
  await expect(tools(page).getByRole('listitem').filter({ hasText: '· done' })).toHaveCount(6);
  await expect(
    page.getByRole('heading', { name: new RegExp(`^Case ${CASES.happy}`) }),
  ).toBeVisible();
  await expect(page.getByText('Shipment scans')).toBeVisible();
  await expect(page.getByText('Late delivery refund')).toBeVisible();
  const latestRun = page.getByRole('region', { name: 'Latest run' });
  await expect(latestRun.getByText('The case view is ready.')).toBeVisible();
  await expect(latestRun.getByText('The case view is ready.')).toHaveCount(1);
  await expect(investigation(page)).toHaveAttribute('data-resyncs', '0');

  const streams = (await streamsOf(request, sessionId)).slice(already);
  expect(streams.flatMap((stream) => stream.ids)).toEqual(range(before + 1, await lastSeq(page)));

  await atBothWidths(page, expectNoSeriousViolations);
});

test('the stream passes next start unbuffered and uncompressed, and cancel ends it', async ({
  page,
}) => {
  const sessionId = await openCase(page, CASES.streaming);
  const before = await lastSeq(page);
  const opened = page.waitForResponse((response) => response.url().includes('/events?'));
  await startStalledRun(page);

  const headers = await (await opened).allHeaders();
  const cookie = (await page.context().cookies())
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
  const raw = await readRaw(
    `${WEB_ORIGIN}/api/v1/sessions/${sessionId}/events?after=${String(before)}`,
    cookie,
  );

  expect(raw.status).toBe(200);
  expect(raw.firstEventWhileOpen).toContain(`id: ${String(before + 1)}\n`);
  for (const seen of [headers, raw.headers]) {
    expect(seen['content-type']).toBe('text/event-stream');
    expect(seen['cache-control']).toBe('no-cache, no-transform');
    expect(seen['x-accel-buffering']).toBe('no');
    expect(seen['content-encoding']).toBeUndefined();
    expect(seen['x-content-type-options']).toBe('nosniff');
    expect(seen['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(seen['x-frame-options']).toBeUndefined();
  }

  await button(page, 'Cancel run').click();

  await expect(runStatus(page)).toHaveText('Cancelled');
  await expect(investigation(page)).toHaveAttribute('data-connection', 'closed');
});

test('a dropped connection resumes with no event lost or repeated', async ({ page, request }) => {
  const sessionId = await openCase(page, CASES.drop);
  const before = await startStalledRun(page);
  const session = { session: sessionId };

  // Hold the reconnect back, cut the stream, then cause an event while the browser is away.
  await harness(request, 'hold', session);
  await harness(request, 'drop', session);
  await expect(investigation(page)).toHaveAttribute('data-connection', 'reconnecting');
  await expect(connection(page)).toHaveText(
    'Warning: Updates paused. What you see may be out of date.',
  );
  const cancelled = page.waitForResponse((response) => response.url().endsWith('/cancel'));
  await button(page, 'Cancel run').click();
  expect((await cancelled).status()).toBe(200);
  await expect(runStatus(page)).toHaveText('Running');
  await harness(request, 'release', session);

  await expect(runStatus(page)).toHaveText('Cancelled');
  await expect(investigation(page)).toHaveAttribute('data-connection', 'closed');
  await expect(investigation(page)).toHaveAttribute('data-last-seq', String(before + 3));
  await expect(investigation(page)).toHaveAttribute('data-resyncs', '0');
  const streams = (await streamsOf(request, sessionId)).slice(-2);
  expect(streams.map((stream) => stream.ids)).toEqual([[before + 1, before + 2], [before + 3]]);
  expect(streams[1]?.lastEventId).toBe(String(before + 2));
});

test('a 204 stops EventSource from reconnecting', async ({ page, request }) => {
  const sessionId = await openCase(page, CASES.stop);
  await ask(page);
  await expect(runStatus(page)).toHaveText('Ready for you to review');
  await expect(investigation(page)).toHaveAttribute('data-connection', 'closed');
  const end = await lastSeq(page);
  const already = (await streamsOf(request, sessionId)).length;

  // A bare EventSource, with none of the app's own logic: replay, end, reconnect, 204, silence.
  const outcome = await page.evaluate(
    (url) =>
      new Promise<{ readyState: number; last: string }>((resolve) => {
        const source = new EventSource(url);
        let last = '';
        source.addEventListener('run.finished', (event) => {
          last = event.lastEventId;
        });
        const watch = setInterval(() => {
          if (source.readyState !== EventSource.CLOSED) return;
          clearInterval(watch);
          resolve({ readyState: source.readyState, last });
        }, 50);
      }),
    `/api/v1/sessions/${sessionId}/events?after=0`,
  );
  await page.waitForTimeout(3_000);

  expect(outcome).toEqual({ readyState: 2, last: String(end) });
  const made = (await streamsOf(request, sessionId)).slice(already);
  expect(made.map((stream) => [stream.status, stream.lastEventId])).toEqual([
    [200, null],
    [204, String(end)],
  ]);
});

test('keepalives hold a silent stream open past the proxy timeout', async ({ page, request }) => {
  // `next start` cuts a silent upstream after 30 s, so this has to outlast that.
  test.setTimeout(90_000);
  const sessionId = await openCase(page, CASES.keepalive);
  const already = (await streamsOf(request, sessionId)).length;
  const before = await startStalledRun(page);

  await page.waitForTimeout(35_000);

  await expect(investigation(page)).toHaveAttribute('data-connection', 'live');
  const made = (await streamsOf(request, sessionId)).slice(already);
  expect(made).toHaveLength(1);
  expect(made[0]).toMatchObject({ open: true });
  expect(made[0]?.keepalives).toBeGreaterThanOrEqual(2);

  await button(page, 'Cancel run').click();

  await expect(runStatus(page)).toHaveText('Cancelled');
  await expect(investigation(page)).toHaveAttribute('data-last-seq', String(before + 3));
  expect((await streamsOf(request, sessionId)).slice(already)).toHaveLength(1);
});

test('sign-in names a 429 and its wait, alike for any email', async ({ page, request }) => {
  test.setTimeout(90_000);
  await harness(request, 'restart', {
    rateLimits: 'RATE_LIMIT_SIGN_IN_FAILURES_PER_EMAIL_MINUTE=1',
  });
  try {
    const attempt = async (email: string) => {
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill('not-the-password');
      await button(page, 'Sign in').click();
    };
    const limited = 'Error: Too many attempts. Try again in 1 minute.';
    const problem = page.getByRole('main').getByRole('alert');
    await page.goto('/sign-in');

    for (const email of [USERS.tier2.email, 'nobody@harbor.example']) {
      await attempt(email);
      await expect(problem).toHaveText('Error: Email or password is not correct.');
      const refused = page.waitForResponse((response) => response.url().endsWith('/sign-in/email'));
      await attempt(email);
      expect((await refused).status()).toBe(429);
      await expect(problem).toHaveText(limited);
    }

    await page.getByLabel('Email').fill(USERS.tier2.email);
    await page.getByLabel('Password').fill(SEED_PASSWORD);
    await button(page, 'Sign in').click();
    await expect(problem).toHaveText(limited);
    await expect(page).toHaveURL(/\/sign-in$/);
  } finally {
    await harness(request, 'restart', { scenarios: SCENARIOS });
  }
});

const tokenCookie = async (page: Page) =>
  (await page.context().cookies()).find((cookie) => cookie.name === 'caselens-csrf')?.value;

test('signing in again in another tab keeps this tab working', async ({ page, context }) => {
  await openCase(page, CASES.happy);
  const before = await tokenCookie(page);
  expect(before).toMatch(/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/);

  const other = await context.newPage();
  await other.goto('/sign-in');
  await other.getByLabel('Email').fill(MANAGER_EMAIL);
  await other.getByLabel('Password').fill(SEED_PASSWORD);
  await button(other, 'Sign in').click();
  await expect(other.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
  expect(await tokenCookie(page)).not.toBe(before);

  const sent = page.waitForRequest((request) => request.url().endsWith('/messages'));
  await ask(page);
  expect((await sent).headers()['x-csrf-token']).toBe(await tokenCookie(page));
  await expect(runStatus(page)).toHaveText('Ready for you to review');
  await other.close();
});

test('a page on another origin cannot send a mutation, and nothing is stored', async ({
  page,
  context,
}) => {
  const sessionId = await openCase(page, CASES.happy);
  const messagesIn = async () => {
    const snapshot = await page.request.get(`/api/v1/sessions/${sessionId}/snapshot`);
    expect(snapshot.ok()).toBe(true);
    return ((await snapshot.json()) as { messages: unknown[] }).messages.length;
  };
  const before = await messagesIn();
  const target = `${WEB_ORIGIN}/api/v1/sessions/${sessionId}/messages`;
  const forged = `{"content":"Forged question","clientMsgId":"${crypto.randomUUID()}","x":"`;

  const forger = await context.newPage();
  await forger.route('http://forger.test/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<form method="post" enctype="text/plain" action="${target}"><input name='${forged}' value='"}'></form><script>document.forms[0].submit()</script>`,
    }),
  );
  const answered = forger.waitForResponse((response) => response.url() === target);
  await forger.goto('http://forger.test/');

  expect((await answered).status()).toBe(403);
  expect(await messagesIn()).toBe(before);
  await forger.close();
});

const sessionCookie = async (page: Page) =>
  (await page.context().cookies()).find((cookie) => cookie.name.includes('session_token'));

const notice = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const problem = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations
      .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      .map((violation) => `${violation.id}: ${violation.help}`),
  ).toEqual([]);
}

async function atBothWidths(page: Page, check: (page: Page) => Promise<void>): Promise<void> {
  const before = page.viewportSize();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await check(page);
  }
  if (before) await page.setViewportSize(before);
}

const restoredFromCache = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });

test('signing out ends the session on the server and opens the sign-in page', async ({
  page,
  playwright,
}) => {
  await openCase(page, CASES.happy);
  expect(await sessionCookie(page)).toBeDefined();
  const held = (await page.context().cookies())
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');

  await signOut(page);

  await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);
  await expect(notice(page, 'You are signed out.')).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);
  expect(await sessionCookie(page)).toBeUndefined();
  const stranger = await playwright.request.newContext();
  const replayed = await stranger.get(`${WEB_ORIGIN}/api/v1/me`, { headers: { cookie: held } });
  expect(replayed.status()).toBe(401);
  await stranger.dispose();
  await expectNoSeriousViolations(page);
});

test('signing out in one tab clears another tab, which sends no request of its own', async ({
  page,
  context,
}) => {
  await openCase(page, CASES.happy);
  const other = await context.newPage();
  await other.goto('/cases');
  await expect(other.getByRole('link', { name: new RegExp(`^${CASES.happy}:`) })).toBeVisible();
  const asked: string[] = [];
  other.on('request', (sent) => {
    if (new URL(sent.url()).pathname.startsWith('/api/')) asked.push(sent.url());
  });

  await signOut(page);

  await expect(other).toHaveURL(/\/sign-in\?reason=signed-out$/);
  await expect(other.getByRole('link', { name: new RegExp(`^${CASES.happy}:`) })).toHaveCount(0);
  expect(asked).toEqual([]);
  await other.close();
});

test('a 401 while a sign-out waits for its answer signs out here and in another tab', async ({
  page,
  context,
}) => {
  await openCase(page, CASES.happy);
  const other = await context.newPage();
  await other.goto('/cases');
  const listed = other.getByRole('link', { name: new RegExp(`^${CASES.happy}:`) });
  await expect(listed).toBeVisible();
  await other.waitForLoadState('networkidle');
  const asked: string[] = [];
  other.on('request', (sent) => {
    if (new URL(sent.url()).pathname.startsWith('/api/')) asked.push(sent.url());
  });

  // The server signs out at once; its answer never reaches the page.
  const signedOutOnServer = new Promise<number>((resolve, reject) => {
    void page
      .route('**/api/v1/auth/sign-out', async (route) => {
        resolve((await route.fetch()).status());
      })
      .catch(reject);
  });
  await signOut(page);
  expect(await signedOutOnServer).toBe(200);
  const question = signOutQuestion(page);
  await expect(question.getByRole('button', { name: 'Signing out…' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toBeVisible();

  const refused = page.waitForResponse((response) => response.status() === 401);
  // The dialog covers the page, so no mouse reaches the link.
  await page
    .getByRole('navigation', { name: 'Main', includeHidden: true })
    .getByRole('link', { name: 'Audit', includeHidden: true })
    .dispatchEvent('click');
  await refused;

  await expect(other).toHaveURL(/\/sign-in\?reason=signed-out$/);
  await expect(listed).toHaveCount(0);
  expect(asked, 'the other tab asked nothing').toEqual([]);
  await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);
  await other.close();
});

test('Back after signing out shows no case data, and a page restored from the cache checks first', async ({
  page,
}) => {
  await openCase(page, CASES.happy);
  const unanswered = 'Could not check your session. Reload the page.';

  await page.route('**/api/v1/me', (route) => route.abort());
  await restoredFromCache(page);
  await expect(investigation(page)).toBeHidden();
  await expect(problem(page, unanswered)).toBeVisible();
  await expectNoSeriousViolations(page);

  await page.unroute('**/api/v1/me');
  await restoredFromCache(page);
  await expect(investigation(page)).toBeVisible();
  await expect(problem(page, unanswered)).toHaveCount(0);

  await page.route('**/api/v1/me', (route) =>
    route.fulfill({
      status: 401,
      json: {
        error: { code: 'unauthenticated', message: 'No session', requestId: crypto.randomUUID() },
      },
    }),
  );
  await restoredFromCache(page);
  await expect(page).toHaveURL(/\/sign-in\?reason=ended$/);
  await page.unroute('**/api/v1/me');

  await openCase(page, CASES.happy);
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in(\?reason=(ended|signed-out))?$/);
  await expect(investigation(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: new RegExp(`^${CASES.happy}:`) })).toHaveCount(0);
});

test('a sign-out the server does not confirm keeps the session and the page, and says so', async ({
  page,
}) => {
  await openCase(page, CASES.happy);
  await page.route('**/api/v1/auth/sign-out', (route) =>
    route.fulfill({
      status: 500,
      json: {
        error: {
          code: 'internal_error',
          message: 'Internal detail',
          requestId: crypto.randomUUID(),
        },
      },
    }),
  );

  await signOut(page);

  await expect(
    problem(
      page,
      'Result not known. The server did not confirm that you are signed out. Try again.',
    ),
  ).toBeVisible();
  await expect(investigation(page)).toBeVisible();
  await expect(page).toHaveURL(/\/cases\/[^/]+$/);
  expect((await page.request.get('/api/v1/me')).status()).toBe(200);
  await expectNoSeriousViolations(page);
});

test('a session ended elsewhere clears the page, and sign-in says unsent text was not kept', async ({
  page,
}) => {
  await openCase(page, CASES.happy);
  const unsent = 'Unsent words about the order';
  await page.getByLabel('Question for the agent').fill(unsent);
  const ended = await page.request.post('/api/v1/auth/sign-out', {
    headers: { origin: WEB_ORIGIN, 'x-csrf-token': (await tokenCookie(page)) ?? '' },
    data: {},
  });
  expect(ended.ok()).toBe(true);

  // Not yet loaded in this tab, so it has to ask the server.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Approvals' })
    .click();

  await expect(page).toHaveURL(/\/sign-in\?reason=ended$/);
  await expect(
    notice(page, 'Your session ended. Sign in to continue. Text you had not sent was not kept.'),
  ).toBeVisible();
  await expect(page.getByText(unsent)).toHaveCount(0);
  await expect(page.getByLabel('Email')).toHaveValue('');
  await expectNoSeriousViolations(page);
});

test('a wrong password says so on the sign-in page, with no redirect and nothing cleared', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(USERS.tier1.email);
  await page.getByLabel('Password').fill('not-the-password');
  await button(page, 'Sign in').click();

  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    'Error: Email or password is not correct.',
  );
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByLabel('Email')).toHaveValue(USERS.tier1.email);
  await expect(page.getByText(/session ended|signed out/i)).toHaveCount(0);
  await expectNoSeriousViolations(page);
});

test('the next person to sign in on this browser sees nothing of the one who signed out', async ({
  page,
}) => {
  const hidden = 'Cannot sign in after password reset';
  await openCase(page, CASES.drop);
  const caseUrl = page.url();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in\?reason=signed-out$/);

  await page.getByLabel('Email').fill(USERS.tier1.email);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
  await expect(accountButton(page)).toHaveAccessibleName(
    `Account: ${USERS.tier1.name}, Tier 1 agent`,
  );
  await expect(page.getByRole('link', { name: new RegExp(`^${CASES.drop}:`) })).toHaveCount(0);
  await expect(page.getByText(hidden)).toHaveCount(0);

  await page.goto(caseUrl);
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'That page does not exist.',
  );
  await expect(page.getByText(hidden)).toHaveCount(0);
  await expect(investigation(page)).toHaveCount(0);
});

test('a run start refused as unavailable says whether anything was started', async ({ page }) => {
  await openCase(page, CASES.happy);
  const cases = [
    {
      answer: {
        status: 503,
        json: {
          error: {
            code: 'service_unavailable',
            message: 'Internal detail',
            requestId: crypto.randomUUID(),
          },
        },
      },
      words:
        'Not started: the server is unavailable right now. Nothing was started. If this continues, ask an administrator.',
    },
    {
      answer: { status: 503, body: '' },
      words:
        'The server is unavailable right now, so the result is not known. Check the case before you try again.',
    },
  ];

  for (const { answer, words } of cases) {
    await page.route('**/api/v1/sessions/*/messages', (route) => route.fulfill(answer));
    await ask(page);
    await expect(problem(page, words)).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.unroute('**/api/v1/sessions/*/messages');
  }
});

test('a run start refused for unset prices says so only when the server gave that reason', async ({
  page,
}) => {
  await openCase(page, CASES.happy);
  const refusal = (reason?: string) => ({
    status: 503,
    json: {
      error: {
        code: 'service_unavailable',
        message: 'Runs cannot start: the server cannot count what a run costs.',
        requestId: crypto.randomUUID(),
        ...(reason === undefined ? {} : { reason }),
      },
    },
  });
  const prices =
    'Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model.';
  const unavailable =
    'Not started: the server is unavailable right now. Nothing was started. If this continues, ask an administrator.';

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const { answer, shown, hidden } of [
      { answer: refusal('prices_not_set'), shown: prices, hidden: unavailable },
      { answer: refusal(), shown: unavailable, hidden: prices },
    ]) {
      await page.route('**/api/v1/sessions/*/messages', (route) => route.fulfill(answer));
      await ask(page);
      await expect(problem(page, shown)).toBeVisible();
      await expect(problem(page, hidden)).toHaveCount(0);
      await expectNoSeriousViolations(page);
      await page.unroute('**/api/v1/sessions/*/messages');
    }
  }
});

test('with the model switched off, the page and the replay say that CaseLens made the view', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await harness(request, 'restart', { scenarios: SCENARIOS, killSwitch: 'on' });
  try {
    await openCase(page, CASES.happy);
    const claimsNothingOfTheAgent = async () => {
      for (const text of [
        'Ready for review',
        'Ready for you to review',
        'could not build a tailored view',
        'ask again',
        AGENT_CAPTION,
      ]) {
        await expect(page.getByText(text)).toHaveCount(0);
      }
    };
    const showsTheTemplate = async () => {
      await expect(runStatus(page)).toHaveText('Finished without the AI model');
      await expect(caption(page)).toHaveText(CASELENS_CAPTION);
      await expect(
        page.getByText('The AI model is switched off on this server. CaseLens made this view'),
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: 'No analysis in this view' })).toBeVisible();
      await expect(page.getByText('Automatic view unavailable')).toHaveCount(0);
      await claimsNothingOfTheAgent();
      await atBothWidths(page, expectNoSeriousViolations);
    };

    await ask(page);
    await showsTheTemplate();

    await page.reload();
    await expect(investigation(page)).toHaveAttribute('data-connection', 'closed');
    await showsTheTemplate();

    await page.getByRole('link', { name: 'Log and replay' }).click();
    const made = page
      .getByRole('list', { name: 'Steps' })
      .getByRole('button', { name: /^Made a plain case view from the case record/ })
      .last();
    await made.click();
    await expect(made).toHaveAttribute('aria-current', 'step');
    await expect(caption(page)).toHaveText(`${CASELENS_CAPTION} It is read-only here.`);
    await claimsNothingOfTheAgent();
    await atBothWidths(page, expectNoSeriousViolations);
  } finally {
    await harness(request, 'restart', { scenarios: SCENARIOS });
  }
});

// Last in the file: it restarts the API the other tests use.
test('a run interrupted by an API crash can be retried from the UI', async ({ page, request }) => {
  test.setTimeout(90_000);
  await harness(request, 'restart', { scenarios: SCENARIOS });
  await openCase(page, CASES.retry);
  await startStalledRun(page);

  await harness(request, 'restart', { scenarios: SCENARIOS_FOR_RETRY });

  // The reaper has to find the stale heartbeat, and the browser has to reconnect by itself.
  await expect(runStatus(page)).toHaveText('Interrupted', { timeout: 30_000 });
  await expect(investigation(page)).toHaveAttribute('data-connection', 'closed');
  await expect(page.getByText('The run was interrupted. You can retry it.')).toBeVisible();

  await button(page, 'Retry run').click();

  await expect(runStatus(page)).toHaveText('Ready for you to review');
  await expect(
    page.getByRole('heading', { name: new RegExp(`^Case ${CASES.retry}`) }),
  ).toBeVisible();
  await expect(investigation(page)).toHaveAttribute('data-resyncs', '0');
});
