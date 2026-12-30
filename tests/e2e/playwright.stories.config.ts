import { defineConfig, devices } from '@playwright/test';

const ORIGIN = 'http://127.0.0.1:6007';

/** The check of the built Storybook. It needs no API and no database. */
export default defineConfig({
  testDir: './stories',
  outputDir: './test-results/stories',
  fullyParallel: true,
  workers: 4,
  forbidOnly: true,
  timeout: 120_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/stories' }]],
  use: { ...devices['Desktop Chrome'], baseURL: ORIGIN, trace: 'retain-on-failure' },
  webServer: {
    command:
      'pnpm --filter @caselens/web storybook:build && pnpm --filter @caselens/web exec vite preview --outDir storybook-static --host 127.0.0.1 --port 6007 --strictPort',
    cwd: '../..',
    url: `${ORIGIN}/index.json`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
