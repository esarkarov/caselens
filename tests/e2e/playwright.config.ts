import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env.CI);
const WEB_URL = 'http://127.0.0.1:3000';
const API_HEALTH_URL = 'http://127.0.0.1:4000/api/v1/healthz';

export default defineConfig({
  testDir: './src',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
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
  ],
});
