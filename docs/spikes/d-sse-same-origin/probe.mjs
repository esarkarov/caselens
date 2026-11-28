// Spike D probe (not product code). Requires: sse-server.mjs on :4000 and `pnpm dev:web` on :3000.
// Usage: node docs/spikes/d-sse-same-origin/probe.mjs
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../tests/e2e/package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const WEB = 'http://127.0.0.1:3000';
const STREAM = `${WEB}/api/v1/spike/sse`;

async function rawStream() {
  const controller = new AbortController();
  const t0 = Date.now();
  const response = await fetch(STREAM, {
    headers: {
      'accept-encoding': 'gzip, deflate, br',
      'last-event-id': '41',
      cookie: 'caselens.session=fetch-probe',
    },
    signal: controller.signal,
  });
  const headers = Object.fromEntries(
    [
      'content-type',
      'content-encoding',
      'cache-control',
      'x-accel-buffering',
      'transfer-encoding',
    ].map((name) => [name, response.headers.get(name)]),
  );
  const chunks = [];
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = decoder.decode(value).trim().replaceAll('\n', ' | ');
    chunks.push({ atMs: Date.now() - t0, text });
    if (chunks.filter((c) => c.text.includes('event: tick')).length === 2) {
      controller.abort();
      break;
    }
  }
  return { status: response.status, headers, chunks };
}

async function browserEventSource() {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    await context.addCookies([
      {
        name: 'caselens.session',
        value: 'browser-probe',
        url: WEB,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const page = await context.newPage();
    await page.goto(WEB);
    return await page.evaluate(
      () =>
        new Promise((resolve) => {
          const t0 = performance.now();
          const received = [];
          const source = new EventSource('/api/v1/spike/sse');
          source.addEventListener('tick', (event) => {
            received.push({ atMs: Math.round(performance.now() - t0), id: event.lastEventId });
            if (received.length === 5) {
              source.close();
              resolve(received);
            }
          });
        }),
    );
  } finally {
    await browser.close();
  }
}

const raw = await rawStream();
await new Promise((resolve) => setTimeout(resolve, 500));
const browser = await browserEventSource();
await new Promise((resolve) => setTimeout(resolve, 500));
const observations = await (await fetch('http://127.0.0.1:4000/api/v1/spike/observations')).json();

process.stdout.write(
  JSON.stringify({ raw, browser, upstreamObservations: observations }, null, 2) + '\n',
);
