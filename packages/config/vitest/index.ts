import { availableParallelism } from 'node:os';

import type { ViteUserConfig } from 'vitest/config';

/**
 * Turborepo starts every package's tests at once, and Vitest alone takes all cores but one per
 * package. A quarter of the cores each keeps the four long suites (web, renderer, repo, api) near
 * one worker per core. Never fewer than the 3 a 4-core CI runner had: 2 there was 5.6 % slower.
 */
const MIN_WORKERS = 3;
const UNIT_TEST_WORKERS = Math.max(MIN_WORKERS, Math.floor(availableParallelism() / 4));

const coverage = {
  provider: 'v8' as const,
  reportsDirectory: 'coverage',
  include: ['src/**'],
};

export const nodeTestConfig = {
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    maxWorkers: UNIT_TEST_WORKERS,
    coverage,
  },
} satisfies ViteUserConfig;

export const jsdomTestConfig = {
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    maxWorkers: UNIT_TEST_WORKERS,
    coverage,
  },
} satisfies ViteUserConfig;
