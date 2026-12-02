import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'api-integration',
    environment: 'node',
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['src/testing/integration-setup.ts'],
    // The suites share one database and the stale-run reaper is global by design, so a suite
    // that moves the clock forward would reap another suite's active runs.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
