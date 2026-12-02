import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'api-integration',
    environment: 'node',
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['src/testing/integration-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
