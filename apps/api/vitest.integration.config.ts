import { defineProject } from 'vitest/config';

/**
 * At most 8 files at once. Per file: a harness pool of 5 (`HARNESS_POOL_SIZE`), plus events 15
 * for its race pool, platform 5 (second harness), run-locks 4, event-stream 2 listeners, approvals
 * 2, log-leaks 2, failure-logging 1. Worst case 71 of PostgreSQL's 97 non-superuser slots, leaving
 * 26 for a dev server (API pool 10, one listener) and tools. See "Integration tests" in `README.md`.
 */
const MAX_FILES_AT_ONCE = 8;

export default defineProject({
  test: {
    name: 'api-integration',
    environment: 'node',
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['src/testing/integration-setup.ts'],
    maxWorkers: MAX_FILES_AT_ONCE,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
