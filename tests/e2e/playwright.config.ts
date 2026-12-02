import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { defineConfig, devices } from '@playwright/test';

import { E2E_DATABASE, PORTS, SCENARIOS, SEED_PASSWORD, WEB_ORIGIN } from './src/runs-setup';

const isCI = Boolean(process.env.CI);
const WEB_URL = 'http://127.0.0.1:3000';
const API_HEALTH_URL = 'http://127.0.0.1:4000/api/v1/healthz';

/** The configured database server, with the run tests' own database on it. */
function e2eDatabaseUrls(): Record<string, string> {
  const envFile = new URL('../../.env', import.meta.url);
  const fromFile = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  return Object.fromEntries(
    (['DATABASE_URL', 'DATABASE_ADMIN_URL'] as const).map((name) => {
      const configured = process.env[name] ?? fromFile[name];
      if (configured === undefined) {
        throw new Error(`${name} is not set: copy .env.example to .env`);
      }
      const url = new URL(configured);
      url.pathname = `/${E2E_DATABASE}`;
      return [name, url.toString()];
    }),
  );
}

const harnessSettings = Buffer.from(
  JSON.stringify({ proxyPort: PORTS.proxy, apiPort: PORTS.api, scenarios: SCENARIOS }),
).toString('base64url');

export default defineConfig({
  testDir: './src',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /runs\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: WEB_URL },
    },
    {
      // One shared API that a test restarts, so these run one after another.
      name: 'runs',
      testMatch: /runs\.spec\.ts/,
      fullyParallel: false,
      use: { ...devices['Desktop Chrome'], baseURL: WEB_ORIGIN },
    },
  ],
  webServer: [
    {
      name: 'api',
      command: 'pnpm --filter @caselens/api dev',
      cwd: '../..',
      url: API_HEALTH_URL,
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
    {
      name: 'web',
      command: 'pnpm --filter @caselens/web dev',
      cwd: '../..',
      url: WEB_URL,
      reuseExistingServer: !isCI,
      timeout: 180_000,
    },
    {
      // The run tests never reuse a server: it must have exactly this configuration.
      name: 'runs-api',
      command: `node src/harness/server.ts ${harnessSettings}`,
      url: `http://127.0.0.1:${String(PORTS.proxy)}/__harness/ready`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...e2eDatabaseUrls(),
        NODE_ENV: 'test',
        LOG_LEVEL: 'warn',
        API_PORT: String(PORTS.api),
        APP_BASE_URL: WEB_ORIGIN,
        SEED_PASSWORD,
        AGENT_RUNNER: 'fake',
        AGENT_FAKE_STEP_DELAY_MS: '150',
        // This instance only: lets the reaper find a crashed run within seconds.
        RUN_HEARTBEAT_INTERVAL_MS: '1000',
        RUN_STALE_AFTER_MS: '4000',
        RUN_REAPER_INTERVAL_MS: '1000',
      },
    },
    {
      // A production build whose /api rewrite points at the harness proxy.
      name: 'runs-web',
      command: `pnpm --filter @caselens/web build && pnpm --filter @caselens/web exec next start --port ${String(PORTS.web)} --hostname 127.0.0.1`,
      cwd: '../..',
      url: WEB_ORIGIN,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { CASELENS_API_ORIGIN: `http://127.0.0.1:${String(PORTS.proxy)}` },
    },
  ],
});
